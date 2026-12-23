import 'dart:convert';
import 'package:http/http.dart' as http;
import '../models/category.dart';
import '../models/meal.dart';
import '../models/recipe.dart';

class MealApi {
  static Future<List<dynamic>> _get(String file, String key,
      [Map<String, String>? params]) async {
    final uri =
    Uri.https('www.themealdb.com', '/api/json/v1/1/$file', params);
    final response = await http.get(uri);
    if (response.statusCode != 200) {
      throw Exception('Mistake ${response.statusCode}');
    }
    return jsonDecode(response.body)[key] ?? [];
  }

  static Future<List<Category>> categories() async {
    final data = await _get('categories.php', 'categories');
    return data.map((e) => Category.fromJson(e)).toList();
  }

  static Future<List<Meal>> mealsByCategory(String category) async {
    final data = await _get('filter.php', 'meals', {'c': category});
    return data.map((e) => Meal.fromJson(e)).toList();
  }

  static Future<List<Meal>> search(String query, String category) async {
    final data = await _get('search.php', 'meals', {'s': query});
    return data
        .where((e) => e['strCategory'] == category)
        .map((e) => Meal.fromJson(e))
        .toList();
  }

  static Future<Recipe> recipe(String id) async {
    final data = await _get('lookup.php', 'meals', {'i': id});
    return Recipe.fromJson(data.first);
  }

  static Future<Recipe> randomRecipe() async {
    final data = await _get('random.php', 'meals');
    return Recipe.fromJson(data.first);
  }
}