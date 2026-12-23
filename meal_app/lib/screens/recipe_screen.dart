import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../models/recipe.dart';
import '../services/meal_service.dart';
import '../widgets/async_view.dart';

class RecipeScreen extends StatelessWidget {
  final String? id;

  const RecipeScreen({super.key, this.id});

  Future<void> _openYoutube(BuildContext context, String url) async {
    final messenger = ScaffoldMessenger.of(context);
    final opened = await launchUrl(Uri.parse(url),
        mode: LaunchMode.externalApplication);
    if (!opened) {
      messenger.showSnackBar(
          const SnackBar(content: Text('Link could not load.')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final heading = text.titleLarge?.copyWith(fontWeight: FontWeight.bold);

    return Scaffold(
      appBar: AppBar(title: Text(id == null ? 'Recipe of the day' : 'Recipe')),
      body: AsyncView<Recipe>(
        load: () => id == null ? MealApi.randomRecipe() : MealApi.recipe(id!),
        builder: (recipe) => ListView(
          children: [
            Image.network(recipe.image, height: 280, fit: BoxFit.cover),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(recipe.name,
                      style: text.headlineMedium
                          ?.copyWith(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 16),
                  Text('Ingredients', style: heading),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final item in recipe.ingredients)
                        Chip(label: Text(item)),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Text('Instructions', style: heading),
                  const SizedBox(height: 8),
                  Text(recipe.instructions,
                      style: text.bodyLarge?.copyWith(height: 1.5)),
                  if (recipe.youtube.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    FilledButton.icon(
                      onPressed: () => _openYoutube(context, recipe.youtube),
                      icon: const Icon(Icons.play_arrow),
                      label: const Text('Watch on YouTube'),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}