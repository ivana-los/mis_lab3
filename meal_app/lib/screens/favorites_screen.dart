import 'package:flutter/material.dart';import '../services/favorites_service.dart';
import '../widgets/meal_card.dart';
import 'recipe_screen.dart';

class FavoritesScreen extends StatelessWidget {
  const FavoritesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Faforites')),
      body: ValueListenableBuilder(
        valueListenable: FavoritesService.favorites,
        builder: (context, meals, _) {
          if (meals.isEmpty) {
            return const Center(child: Text('Favorites empty.'));
          }
          return GridView.builder(
            padding: const EdgeInsets.all(8),
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
              maxCrossAxisExtent: 220,
              childAspectRatio: 0.8,
            ),
            itemCount: meals.length,
            itemBuilder: (context, i) => MealCard(
              meal: meals[i],
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => RecipeScreen(id: meals[i].id),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}