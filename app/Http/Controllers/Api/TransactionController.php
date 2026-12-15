<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Account;
use App\Models\Category;
use App\Models\Transaction;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class TransactionController extends Controller
{
    private function filtered(Request $request)
    {
        $data = $request->validate([
            'search' => 'nullable|string|max:255', 'type' => 'nullable|in:income,expense,transfer',
            'account_id' => 'nullable|integer', 'category_id' => 'nullable|integer',
            'from' => 'nullable|date', 'to' => 'nullable|date'.($request->filled('from') ? '|after_or_equal:from' : ''),
            'min_amount' => 'nullable|numeric|min:0', 'max_amount' => 'nullable|numeric|min:0'.($request->filled('min_amount') ? '|gte:min_amount' : ''),
        ]);
        $query = $request->user()->transactions()->with(['account', 'toAccount', 'category'])->orderByDesc('transaction_date')->orderByDesc('id');
        if (! empty($data['search'])) {
            $query->where(fn ($q) => $q->where('title', 'like', '%'.$data['search'].'%')->orWhere('note', 'like', '%'.$data['search'].'%'));
        }
        foreach (['type', 'category_id'] as $field) {
            if (! empty($data[$field])) {
                $query->where($field, $data[$field]);
            }
        }
        if (! empty($data['account_id'])) {
            $query->where(fn ($q) => $q->where('account_id', $data['account_id'])->orWhere('to_account_id', $data['account_id']));
        }
        foreach (['from' => '>=', 'to' => '<='] as $field => $operator) {
            if (! empty($data[$field])) {
                $query->whereDate('transaction_date', $operator, $data[$field]);
            }
        }
        foreach (['min_amount' => '>=', 'max_amount' => '<='] as $field => $operator) {
            if (isset($data[$field])) {
                $query->where('amount', $operator, $data[$field]);
            }
        }

        return $query;
    }

    public function index(Request $request)
    {
        return $this->filtered($request)->paginate(20);
    }

    public function export(Request $request)
    {
        $query = $this->filtered($request);

        return response()->streamDownload(function () use ($query) {
            $file = fopen('php://output', 'w');
            fputcsv($file, ['Date', 'Title', 'Type', 'Amount', 'Currency', 'Account', 'To account', 'Category', 'Note']);
            foreach ($query->lazy(200) as $row) {
                $cells = [$row->transaction_date->toDateString(), $row->title, $row->type, $row->amount, $row->account?->currency, $row->account?->name, $row->toAccount?->name, $row->category?->name, $row->note];
                // Prevent spreadsheet software from interpreting user text as formulas.
                $cells = array_map(fn ($cell) => preg_match('/^[\\s]*[=+@-]/u', (string) $cell) ? "'".$cell : ($cell ?? ''), $cells);
                fputcsv($file, $cells);
            }
            fclose($file);
        }, 'transactions.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    public function uploadReceipt(Request $request, Transaction $transaction)
    {
        abort_unless($transaction->user_id === $request->user()->id, 403);
        $request->validate(['receipt' => 'required|file|mimes:jpg,jpeg,png,pdf|max:5120']);
        $path = $request->file('receipt')->store('receipts', 'local');
        abort_unless($path, 500, 'Unable to store receipt.');
        $oldPath = $transaction->receipt_path;
        $transaction->update(['receipt_path' => $path]);
        if ($oldPath) {
            Storage::disk('local')->delete($oldPath);
        }

        return $transaction;
    }

    public function receipt(Request $request, Transaction $transaction)
    {
        abort_unless($transaction->user_id === $request->user()->id, 403);
        abort_unless($transaction->receipt_path && Storage::disk('local')->exists($transaction->receipt_path), 404);

        return Storage::disk('local')->download($transaction->receipt_path, 'receipt-'.$transaction->id.'.'.pathinfo($transaction->receipt_path, PATHINFO_EXTENSION));
    }

    public function deleteReceipt(Request $request, Transaction $transaction)
    {
        abort_unless($transaction->user_id === $request->user()->id, 403);
        $oldPath = $transaction->receipt_path;
        $transaction->update(['receipt_path' => null]);
        if ($oldPath) {
            Storage::disk('local')->delete($oldPath);
        }

        return response()->noContent();
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'type' => 'required|in:income,expense,transfer',
            'account_id' => 'required|exists:accounts,id',
            'to_account_id' => 'required_if:type,transfer|nullable|exists:accounts,id|different:account_id',
            'category_id' => 'prohibited_if:type,transfer|nullable|exists:categories,id',
            'amount' => 'required|numeric|min:0.01',
            'title' => 'required|string|max:255',
            'note' => 'nullable|string',
            'transaction_date' => 'required|date',
        ]);

        $this->authorizeOwnedResources($request, $data);

        return $request->user()->transactions()->create($data);
    }

    public function show(Request $request, Transaction $transaction)
    {
        abort_unless($transaction->user_id === $request->user()->id, 403);

        return $transaction->load(['account', 'toAccount', 'category']);
    }

    public function update(Request $request, Transaction $transaction)
    {
        abort_unless($transaction->user_id === $request->user()->id, 403);

        $data = $request->validate([
            'type' => 'sometimes|in:income,expense,transfer',
            'account_id' => 'sometimes|exists:accounts,id',
            'to_account_id' => 'nullable|exists:accounts,id|different:account_id',
            'category_id' => 'nullable|exists:categories,id',
            'amount' => 'sometimes|numeric|min:0.01',
            'title' => 'sometimes|string|max:255',
            'note' => 'nullable|string',
            'transaction_date' => 'sometimes|date',
        ]);

        $this->authorizeOwnedResources($request, $data);

        $transaction->update($data);

        return $transaction;
    }

    public function destroy(Request $request, Transaction $transaction)
    {
        abort_unless($transaction->user_id === $request->user()->id, 403);
        $path = $transaction->receipt_path;
        $transaction->delete();
        if ($path) {
            Storage::disk('local')->delete($path);
        }

        return response()->noContent();
    }

    /**
     * account_id / to_account_id / category_id must belong to the
     * authenticated user (or, for categories, be a global default) —
     * otherwise a user could link a transaction to someone else's
     * account by guessing an id.
     */
    private function authorizeOwnedResources(Request $request, array $data): void
    {
        $userId = $request->user()->id;

        foreach (['account_id', 'to_account_id', 'category_id'] as $field) {
            if (empty($data[$field])) {
                continue;
            }

            $model = $field === 'category_id' ? Category::class : Account::class;
            $owned = $model::where('id', $data[$field])
                ->where(function ($query) use ($userId, $model) {
                    $query->where('user_id', $userId);
                    if ($model === Category::class) {
                        $query->orWhereNull('user_id');
                    }
                })
                ->exists();

            abort_unless($owned, 403, "Invalid {$field}.");
        }
    }
}
