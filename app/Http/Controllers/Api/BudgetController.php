<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;

class BudgetController extends Controller
{
    public function show(Request $request)
    {
        return ['monthly_limit' => $request->user()->budget?->monthly_limit ?? 0, 'spent' => $request->user()->transactions()->where('type', 'expense')->whereBetween('transaction_date', [now()->startOfMonth()->toDateString(), now()->endOfMonth()->toDateString()])->sum('amount')];
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'monthly_limit' => 'required|numeric|min:0',
        ]);

        return $request->user()->budget()->updateOrCreate([], $data);
    }
}
