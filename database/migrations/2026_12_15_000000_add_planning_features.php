<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('category_budgets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('category_id')->constrained()->cascadeOnDelete();
            $table->decimal('monthly_limit', 14, 2);
            $table->timestamps();
            $table->unique(['user_id', 'category_id']);
        });
        Schema::create('recurring_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('account_id')->constrained()->cascadeOnDelete();
            $table->foreignId('category_id')->nullable()->constrained()->nullOnDelete();
            $table->string('title');
            $table->string('type');
            $table->decimal('amount', 14, 2);
            $table->string('frequency');
            $table->date('next_due_date');
            $table->date('anchor_date')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });
        Schema::table('transactions', function (Blueprint $table) {
            $table->string('receipt_path')->nullable();
            $table->foreignId('recurring_transaction_id')->nullable()->constrained()->nullOnDelete();
            $table->unique(['recurring_transaction_id', 'transaction_date']);
        });
    }

    public function down(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            $table->dropUnique(['recurring_transaction_id', 'transaction_date']);
            $table->dropConstrainedForeignId('recurring_transaction_id');
            $table->dropColumn('receipt_path');
        });
        Schema::dropIfExists('recurring_transactions');
        Schema::dropIfExists('category_budgets');
    }
};
