<?php

namespace App\Console\Commands;

use App\Models\RecurringTransaction;
use App\Models\Transaction;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class ProcessRecurringTransactions extends Command
{
    protected $signature = 'transactions:process-recurring';

    protected $description = 'Post due recurring transactions once per occurrence';

    public function handle(): int
    {
        $count = 0;
        RecurringTransaction::where('is_active', true)->whereDate('next_due_date', '<=', today())->orderBy('id')->chunkById(100, function ($rules) use (&$count) {
            foreach ($rules as $rule) {
                DB::transaction(function () use ($rule, &$count) {
                    $rule = RecurringTransaction::whereKey($rule->id)->lockForUpdate()->first();
                    if (! $rule || ! $rule->is_active || ! User::whereKey($rule->user_id)->where('is_active', true)->exists()) {
                        return;
                    }
                    while ($rule->next_due_date->lte(today())) {
                        Transaction::firstOrCreate(['recurring_transaction_id' => $rule->id, 'transaction_date' => $rule->next_due_date->toDateString()], [
                            'user_id' => $rule->user_id, 'account_id' => $rule->account_id, 'category_id' => $rule->category_id,
                            'title' => $rule->title, 'type' => $rule->type, 'amount' => $rule->amount,
                        ]);
                        $date = $rule->next_due_date->copy();
                        $rule->next_due_date = match ($rule->frequency) {
                            'weekly' => $date->addWeek(), 'yearly' => $date->addYearNoOverflow(), default => $date->addMonthNoOverflow(),
                        };
                        if ($rule->frequency !== 'weekly') {
                            $anchorDay = ($rule->anchor_date ?? $date)->day;
                            $rule->next_due_date = $rule->next_due_date->copy()->day(min($anchorDay, $rule->next_due_date->daysInMonth));
                        }
                        $count++;
                    }
                    $rule->save();
                });
            }
        });
        $this->info("Processed {$count} recurring occurrences.");

        return self::SUCCESS;
    }
}
