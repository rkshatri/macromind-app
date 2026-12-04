# Nutrient verification report

Source: USDA FoodData Central, SR Legacy. Generated 2026-12-04.

| Status | Foods | Meaning |
|---|---|---|
| match | 163 | Within 10% of USDA (or small absolute tolerance) |
| corrected | 11 | Differed; replaced with USDA values (--apply) |
| differs | 1 | Differs from USDA; review (run with --apply to correct confident matches) |
| weak_match | 6 | No confident USDA match for the hint; fix the `usda` field |
| no_grams | 0 | Serving has no gram weight, so it can't be compared |
| recipe_estimate | 105 | Mixed dish: summed from typical ingredients, not directly verifiable |

## Needs attention

| Food | Status | USDA match (score) | Differences |
|---|---|---|---|
| Chicken sausage, cooked | corrected | Sausage, chicken, beef, pork, skinless, smoked (1) | kcal 150 → 183.6; protein 14 → 11.6; carbs 3 → 6.9; fat 9 → 12.2 |
| Ground turkey 93/7, cooked | corrected | Turkey, ground, 93% lean, 7% fat, pan-broiled crumbles (1) | kcal 153 → 181; fat 6.8 → 9.9 |
| Pork loin, lean, roasted | corrected | Pork, fresh, loin, whole, separable lean only, cooked, roasted (1) | kcal 147 → 177.7; fat 5.4 → 8.2 |
| Pork breakfast sausage links | differs | Pork sausage, reduced sodium, cooked (0.6) | kcal 162 → 130.1; protein 9.1 → 4.5; carbs 0.8 → 3.9; fat 13.6 → 10.7 |
| Paneer | weak_match | Bread, cheese (0.3333333333333333) | — |
| Low-fat fruit yogurt | corrected | Yogurt, fruit, low fat, 10 grams protein per 8 ounce (1) | carbs 24.2 → 28.6 |
| Whey protein shake (with water) | corrected | Beverages, Whey protein powder isolate (1) | kcal 120 → 107.7; protein 24 → 17.4; carbs 3 → 8.7 |
| Hummus | corrected | Hummus, commercial (1) | kcal 100 → 142.2; fat 5.8 → 10.7 |
| Brown rice, cooked | weak_match | Rice, white, long-grain, regular, enriched, cooked (0.5) | — |
| Whole wheat pasta, cooked | weak_match | Pasta, whole grain, 51% whole wheat, remaining unenriched semolina, cooked (0.4444444444444444) | — |
| Hash brown patty | corrected | Potatoes, hash brown, frozen, plain, prepared, pan fried in canola oil (1) | carbs 15 → 18; fat 9 → 7.3 |
| Granola | corrected | Cereals ready-to-eat, granola, homemade (1) | carbs 20 → 16.2; fat 5 → 7.3 |
| Cheddar cheese | weak_match | Cheese, american cheddar, imitation (0.5) | — |
| Balsamic vinaigrette | weak_match | Salad dressing, peppercorn dressing, commercial, regular (0.5714285714285714) | — |
| Basil pesto | corrected | Sauce, pesto, ready-to-serve, refrigerated (1) | kcal 160 → 133.8; fat 16 → 12 |
| Sports drink | weak_match | Beverages, Tropical Punch, ready-to-drink (0.5714285714285714) | — |
| Lean ground beef 96/4, cooked | corrected | Beef, ground, 95% lean meat / 5% fat, crumbles, cooked, pan-browned (1) | kcal 136 → 164; fat 4.4 → 6.4 |
| Chicken breast, canned, drained | corrected | Chicken, canned, meat only, with broth (1) | kcal 121 → 186.4; fat 1.8 → 9 |
