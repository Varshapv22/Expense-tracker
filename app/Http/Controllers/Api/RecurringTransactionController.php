<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\RecurringTransaction;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class RecurringTransactionController extends Controller
{
    public function index(Request $request)
    {
        return RecurringTransaction::where('user_id', $request->user()->id)->with(['account', 'category'])->orderBy('next_due_date')->get();
    }

    public function store(Request $request)
    {
        return RecurringTransaction::create($this->data($request) + ['user_id' => $request->user()->id]);
    }

    public function update(Request $request, RecurringTransaction $recurringTransaction)
    {
        abort_unless($recurringTransaction->user_id === $request->user()->id, 403);
        $data = $this->data($request, true);
        if (isset($data['next_due_date'])) {
            $data['anchor_date'] = $data['next_due_date'];
        }
        $recurringTransaction->update($data);

        return $recurringTransaction;
    }

    public function destroy(Request $request, RecurringTransaction $recurringTransaction)
    {
        abort_unless($recurringTransaction->user_id === $request->user()->id, 403);
        $recurringTransaction->delete();

        return response()->noContent();
    }

    private function data(Request $request, bool $partial = false): array
    {
        $required = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'title' => "$required|string|max:255", 'amount' => "$required|numeric|min:0.01",
            'type' => "$required|in:income,expense", 'frequency' => "$required|in:weekly,monthly,yearly",
            'next_due_date' => "$required|date", 'is_active' => 'sometimes|boolean',
            'account_id' => [$required, Rule::exists('accounts', 'id')->where('user_id', $request->user()->id)],
            'category_id' => ['nullable', Rule::exists('categories', 'id')->where(fn ($q) => $q->where('user_id', $request->user()->id)->orWhereNull('user_id'))],
        ]);
    }
}
