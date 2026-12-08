// What an expense can be for. New entries use ACTIVE; LEGACY values stay valid so older records still load.
export const ACTIVE_EXPENSE_CATEGORIES = ['ELECTRICITY', 'WIFI', 'VEGETABLES', 'MILK', 'GAS', 'GROCERY', 'MAINTENANCE', 'SALARY', 'CLEANING', 'OTHER']
export const LEGACY_EXPENSE_CATEGORIES = ['WATER', 'INTERNET', 'FOOD', 'SUPPLIES', 'TAX', 'MARKETING']
export const EXPENSE_CATEGORIES = [...ACTIVE_EXPENSE_CATEGORIES, ...LEGACY_EXPENSE_CATEGORIES]
