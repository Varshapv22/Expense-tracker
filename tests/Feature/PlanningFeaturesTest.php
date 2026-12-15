<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\RecurringTransaction;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PlanningFeaturesTest extends TestCase
{
    use RefreshDatabase;

    private function account(User $user): Account
    {
        return $user->accounts()->create(['name' => 'Cash', 'type' => 'cash', 'currency' => 'INR', 'opening_balance' => 0]);
    }

    private function transaction(User $user, Account $account, array $data = []): Transaction
    {
        return $user->transactions()->create($data + ['account_id' => $account->id, 'title' => 'Lunch', 'amount' => 100, 'type' => 'expense', 'transaction_date' => today()->toDateString()]);
    }

    public function test_password_recovery_sends_reset_link_and_revokes_existing_tokens(): void
    {
        Notification::fake();
        $user = User::factory()->create(['is_active' => true]);
        $user->createToken('existing');
        $this->postJson('/api/forgot-password', ['email' => $user->email])->assertOk();
        Notification::assertSentTo($user, ResetPassword::class, function ($notification) use ($user) {
            $this->assertStringContainsString('reset_token=', $notification->toMail($user)->actionUrl);
            $this->postJson('/api/reset-password', ['email' => $user->email, 'token' => $notification->token, 'password' => 'new-password', 'password_confirmation' => 'new-password'])->assertOk();

            return true;
        });
        $this->assertTrue(Hash::check('new-password', $user->fresh()->password));
        $this->assertSame(0, $user->tokens()->count());
        $this->postJson('/api/forgot-password', ['email' => 'unknown@example.com'])->assertOk()->assertJsonPath('message', 'If an account exists for this email, a reset link has been sent.');
        $this->postJson('/api/reset-password', ['email' => $user->email, 'token' => 'invalid', 'password' => 'another-password', 'password_confirmation' => 'another-password'])->assertUnprocessable();
    }

    public function test_filters_and_export_include_only_matching_owned_transactions(): void
    {
        $user = User::factory()->create(['is_active' => true]);
        $account = $this->account($user);
        $this->transaction($user, $account, ['title' => '=Lunch', 'amount' => 250]);
        $this->transaction($user, $account, ['title' => 'Taxi', 'amount' => 50]);
        $other = User::factory()->create(['is_active' => true]);
        $this->transaction($other, $this->account($other), ['title' => 'Other Lunch']);
        Sanctum::actingAs($user);
        $this->getJson('/api/transactions?search=Lunch&min_amount=200&type=expense')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.title', '=Lunch');
        $csv = $this->get('/api/transactions/export?search=Lunch')->assertOk()->streamedContent();
        $this->assertStringContainsString("'=Lunch", $csv);
        $this->assertStringNotContainsString('Other Lunch', $csv);
        $this->assertStringNotContainsString('Taxi', $csv);
        $this->getJson('/api/transactions?max_amount=100')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/transactions?to='.today()->toDateString())->assertOk()->assertJsonCount(2, 'data');
        $this->getJson('/api/transactions?from=2026-12-20&to=2026-12-01')->assertUnprocessable();
    }

    public function test_receipts_are_private_validated_and_removed_with_the_transaction(): void
    {
        Storage::fake('local');
        $user = User::factory()->create(['is_active' => true]);
        $transaction = $this->transaction($user, $this->account($user));
        Sanctum::actingAs($user);
        $this->postJson("/api/transactions/{$transaction->id}/receipt", ['receipt' => UploadedFile::fake()->create('receipt.pdf', 10, 'application/pdf')])->assertOk();
        $path = $transaction->fresh()->receipt_path;
        Storage::disk('local')->assertExists($path);
        $this->getJson("/api/transactions/{$transaction->id}/receipt")->assertOk();
        $this->postJson("/api/transactions/{$transaction->id}/receipt", ['receipt' => UploadedFile::fake()->create('script.html', 1, 'text/html')])->assertUnprocessable();
        Sanctum::actingAs(User::factory()->create(['is_active' => true]));
        $this->getJson("/api/transactions/{$transaction->id}/receipt")->assertForbidden();
        $this->deleteJson("/api/transactions/{$transaction->id}/receipt")->assertForbidden();
        $this->deleteJson("/api/transactions/{$transaction->id}")->assertForbidden();
        Sanctum::actingAs($user);
        $this->deleteJson("/api/transactions/{$transaction->id}")->assertNoContent();
        Storage::disk('local')->assertMissing($path);
    }

    public function test_category_budgets_alert_on_monthly_spend_and_reject_other_users_categories(): void
    {
        $this->travelTo(now()->setDate(2026, 12, 15));
        $user = User::factory()->create(['is_active' => true]);
        $category = $user->categories()->create(['name' => 'Food', 'type' => 'expense']);
        $account = $this->account($user);
        $this->transaction($user, $account, ['amount' => 85, 'category_id' => $category->id]);
        $this->transaction($user, $account, ['amount' => 1000, 'category_id' => $category->id, 'transaction_date' => '2026-11-15']);
        Sanctum::actingAs($user);
        $this->postJson('/api/category-budgets', ['category_id' => $category->id, 'monthly_limit' => 100])->assertSuccessful();
        $this->getJson('/api/category-budgets')->assertOk()->assertJsonPath('0.alert', 'near');
        $this->assertEquals(85, $this->getJson('/api/budget')->json('spent'));
        $other = User::factory()->create(['is_active' => true]);
        Sanctum::actingAs($other);
        $this->postJson('/api/category-budgets', ['category_id' => $category->id, 'monthly_limit' => 100])->assertUnprocessable();
        $this->getJson('/api/category-budgets')->assertExactJson([]);
        $this->travelBack();
    }

    public function test_recurring_processing_catches_up_and_does_not_duplicate_or_process_paused_entries(): void
    {
        $this->travelTo(now()->setDate(2026, 12, 15)->startOfDay());
        $user = User::factory()->create(['is_active' => true]);
        $account = $this->account($user);
        $rule = RecurringTransaction::create(['user_id' => $user->id, 'account_id' => $account->id, 'title' => 'Rent', 'amount' => 500, 'type' => 'expense', 'frequency' => 'monthly', 'next_due_date' => '2026-10-01']);
        RecurringTransaction::create(['user_id' => $user->id, 'account_id' => $account->id, 'title' => 'Paused', 'amount' => 20, 'type' => 'expense', 'frequency' => 'weekly', 'next_due_date' => '2026-10-01', 'is_active' => false]);
        $this->artisan('transactions:process-recurring')->assertSuccessful();
        $this->artisan('transactions:process-recurring')->assertSuccessful();
        $this->assertSame(3, Transaction::count());
        $this->assertSame('2027-01-01', $rule->fresh()->next_due_date->toDateString());
        $this->travelBack();
    }

    public function test_month_end_rules_return_to_original_day_and_inactive_users_are_skipped(): void
    {
        $this->travelTo(now()->setDate(2027, 3, 31)->startOfDay());
        $user = User::factory()->create(['is_active' => true]);
        $rule = RecurringTransaction::create(['user_id' => $user->id, 'account_id' => $this->account($user)->id, 'title' => 'Month end', 'amount' => 10, 'type' => 'expense', 'frequency' => 'monthly', 'next_due_date' => '2027-01-31']);
        $this->artisan('transactions:process-recurring')->assertSuccessful();
        $this->assertSame(['2027-01-31', '2027-02-28', '2027-03-31'], Transaction::orderBy('transaction_date')->get()->map(fn ($row) => $row->transaction_date->toDateString())->all());
        $user->update(['is_active' => false]);
        $this->travelTo(now()->setDate(2027, 5, 1));
        $this->artisan('transactions:process-recurring')->assertSuccessful();
        $this->assertSame(3, Transaction::count());
        $this->assertSame('2027-04-30', $rule->fresh()->next_due_date->toDateString());
        $this->travelBack();
    }

    public function test_planning_endpoints_are_user_scoped_and_reject_foreign_accounts(): void
    {
        $owner = User::factory()->create(['is_active' => true]);
        $account = $this->account($owner);
        Sanctum::actingAs($owner);
        $bill = $this->postJson('/api/bills', ['name' => 'Electricity', 'amount' => 50, 'due_date' => today()->toDateString()])->assertSuccessful()->json('id');
        $sub = $this->postJson('/api/subscriptions', ['name' => 'Music', 'amount' => 10, 'next_billing_date' => today()->toDateString(), 'billing_cycle' => 'monthly'])->assertSuccessful()->json('id');
        $ruleData = ['title' => 'Rent', 'amount' => 100, 'account_id' => $account->id, 'type' => 'expense', 'frequency' => 'monthly', 'next_due_date' => today()->toDateString()];
        $rule = $this->postJson('/api/recurring-transactions', $ruleData)->assertSuccessful()->json('id');
        $this->getJson('/api/reminders')->assertOk()->assertJsonCount(3);
        Sanctum::actingAs(User::factory()->create(['is_active' => true]));
        foreach (['bills' => $bill, 'subscriptions' => $sub, 'recurring-transactions' => $rule] as $resource => $id) {
            $this->getJson("/api/{$resource}")->assertExactJson([]);
            $this->putJson("/api/{$resource}/{$id}", ['name' => 'Changed', 'title' => 'Changed'])->assertForbidden();
            $this->deleteJson("/api/{$resource}/{$id}")->assertForbidden();
        }
        $this->postJson('/api/recurring-transactions', $ruleData)->assertUnprocessable();
        $this->getJson('/api/reminders')->assertExactJson([]);
    }
}
