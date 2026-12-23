
import 'package:flutter/material.dart';
import '../models/category.dart';
import '../services/meal_service.dart';
import '../widgets/async_view.dart';
import '../widgets/category_card.dart';
import '../widgets/random_button.dart';
import '../widgets/search_field.dart';
import 'meals_screen.dart';
import 'favorites_screen.dart';
class CategoriesScreen extends StatefulWidget {
  const CategoriesScreen({super.key});

  @override
  State<CategoriesScreen> createState() => _CategoriesScreenState();
}

class _CategoriesScreenState extends State<CategoriesScreen> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Categories'),
        actions: [
          IconButton(
            icon: const Icon(Icons.favorite),
            tooltip: 'Favorites',
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => const FavoritesScreen()),
            ),
          ),
          const RandomButton(),
        ],      ),
      body: Column(
        children: [
          SearchField(
            hint: 'Search categories',
            onChanged: (value) => setState(() => _query = value),
          ),
          Expanded(
            child: AsyncView<List<Category>>(
              load: MealApi.categories,
              builder: (all) {
                final list = all
                    .where((c) => c.name
                    .toLowerCase()
                    .contains(_query.trim().toLowerCase()))
                    .toList();
                if (list.isEmpty) {
                  return const Center(child: Text('Category not found.'));
                }
                return ListView.builder(
                  itemCount: list.length,
                  itemBuilder: (context, i) => CategoryCard(
                    category: list[i],
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => MealsScreen(category: list[i].name),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}