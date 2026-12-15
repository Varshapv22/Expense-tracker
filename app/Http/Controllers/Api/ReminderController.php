<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\RecurringTransaction;
use Illuminate\Http\Request;

class ReminderController extends Controller
{
    public function __invoke(Request $request)
    {
        $until = today()->addDays(7)->toDateString();
        $items = [];
        foreach ($request->user()->bills()->where('is_paid', false)->whereDate('due_date', '<=', $until)->get() as $bill) {
            $items[] = ['kind' => 'Bill', 'name' => $bill->name, 'date' => $bill->due_date->toDateString(), 'amount' => $bill->amount];
        }
        foreach ($request->user()->subscriptions()->where('is_active', true)->whereDate('next_billing_date', '<=', $until)->get() as $sub) {
            $items[] = ['kind' => 'Subscription', 'name' => $sub->name, 'date' => $sub->next_billing_date->toDateString(), 'amount' => $sub->amount];
        }
        foreach (RecurringTransaction::where('user_id', $request->user()->id)->where('is_active', true)->whereDate('next_due_date', '<=', $until)->get() as $recurring) {
            $items[] = ['kind' => 'Recurring transaction', 'name' => $recurring->title, 'date' => $recurring->next_due_date->toDateString(), 'amount' => $recurring->amount];
        }

        return collect($items)->sortBy('date')->values();
    }
}
