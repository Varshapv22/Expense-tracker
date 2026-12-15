<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CategoryBudget;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class CategoryBudgetController extends Controller
{
    public function index(Request $request)
    {
        return CategoryBudget::where('user_id', $request->user()->id)->with('category')->get()->map(function ($budget) use ($request) {
            $spent = $request->user()->transactions()->where('type', 'expense')->where('category_id', $budget->category_id)
                ->whereBetween('transaction_date', [now()->startOfMonth()->toDateString(), now()->endOfMonth()->toDateString()])->sum('amount');
            $budget->setAttribute('spent', $spent);
            $budget->setAttribute('alert', $spent >= $budget->monthly_limit ? 'over' : ($spent >= $budget->monthly_limit * .8 ? 'near' : null));

            return $budget;
        });
    }

    public function store(Request $request)
    {
        $data = $request->validate(['category_id' => ['required', Rule::exists('categories', 'id')->where(fn ($q) => $q->where('type', 'expense')->where(fn ($q) => $q->where('user_id', $request->user()->id)->orWhereNull('user_id')))], 'monthly_limit' => 'required|numeric|min:0.01']);

        return CategoryBudget::updateOrCreate(['user_id' => $request->user()->id, 'category_id' => $data['category_id']], $data);
    }

    public function destroy(Request $request, CategoryBudget $categoryBudget)
    {
        abort_unless($categoryBudget->user_id === $request->user()->id, 403);
        $categoryBudget->delete();

        return response()->noContent();
    }
}
