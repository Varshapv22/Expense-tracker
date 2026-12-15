<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class RecurringTransaction extends Model
{
    protected $fillable = ['user_id', 'account_id', 'category_id', 'title', 'type', 'amount', 'frequency', 'next_due_date', 'is_active', 'anchor_date'];

    protected $casts = ['amount' => 'decimal:2', 'next_due_date' => 'date:Y-m-d', 'is_active' => 'boolean', 'anchor_date' => 'date:Y-m-d'];

    protected static function booted(): void
    {
        static::creating(function ($rule) {
            $rule->anchor_date = $rule->next_due_date;
        });
    }

    public function account()
    {
        return $this->belongsTo(Account::class);
    }

    public function category()
    {
        return $this->belongsTo(Category::class);
    }
}
