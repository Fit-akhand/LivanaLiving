// A SAMPLE week, only to show how the menu looks. It is not Livana Living's menu: replace it with the real
// one before saving. The note below is printed on the poster so nobody mistakes it for the real thing.
const week = {
  MON: { BREAKFAST: 'Idli + Sambar + Tea', LUNCH: 'Moong Dal + Rice + Roti + Salad', DINNER: 'Paneer Bhurji + Roti + Rice' },
  TUE: { BREAKFAST: 'Upma + Chutney + Tea', LUNCH: 'Chana Curry + Rice + Roti', DINNER: 'Mixed Vegetables + Dal + Roti' },
  WED: { BREAKFAST: 'Bread + Butter + Fruit + Tea', LUNCH: 'Lobia Curry + Rice + Roti', DINNER: 'Egg or Paneer Curry + Rice + Roti' },
  THU: { BREAKFAST: 'Vegetable Poha + Tea', LUNCH: 'Sambar + Rice + Vegetable Fry', DINNER: 'Dal Tadka + Seasonal Vegetable + Roti' },
  FRI: { BREAKFAST: 'Stuffed Paratha + Curd + Tea', LUNCH: 'Vegetable Biryani + Raita', DINNER: 'Aloo Matar + Dal + Roti' },
  SAT: { BREAKFAST: 'Vegetable Sandwich + Milk', LUNCH: 'Curry Pakora + Rice + Roti', DINNER: 'Vegetable Noodles + Soup' },
  SUN: { BREAKFAST: 'Dosa + Chutney + Tea', LUNCH: 'Special Lunch: Pulao + Paneer + Sweet', DINNER: 'Khichdi + Curd + Papad' },
}

export const SAMPLE_MENU_NOTE = 'SAMPLE MENU. Replace with the real menu.'

export const STANDARD_MENU = {
  meals: ['BREAKFAST', 'LUNCH', 'DINNER'],
  entries: Object.entries(week).flatMap(([day, meals]) => Object.entries(meals).map(([meal, items]) => ({ day, meal, items }))),
}
