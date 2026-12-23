import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/meal.dart';

class FavoritesService {
  static final favorites = ValueNotifier<List<Meal>>([]);

  static Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getStringList('favorites') ?? [];
    favorites.value = saved.map((s) => Meal.fromJson(jsonDecode(s))).toList();
  }

  static bool isFavorite(String id) => favorites.value.any((m) => m.id == id);

  static Future<void> toggle(Meal meal) async {
    favorites.value = isFavorite(meal.id)
        ? favorites.value.where((m) => m.id != meal.id).toList()
        : [...favorites.value, meal];

    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList(
      'favorites',
      favorites.value
          .map((m) => jsonEncode(
          {'idMeal': m.id, 'strMeal': m.name, 'strMealThumb': m.image}))
          .toList(),
    );
  }
}