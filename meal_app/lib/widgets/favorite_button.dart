import 'package:flutter/material.dart';
import '../models/meal.dart';
import '../services/favorites_service.dart';

class FavoriteButton extends StatelessWidget {
  final Meal meal;

  const FavoriteButton({super.key, required this.meal});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder(
      valueListenable: FavoritesService.favorites,
      builder: (context, _, __) {
        final selected = FavoritesService.isFavorite(meal.id);
        return IconButton.filled(
          style: IconButton.styleFrom(backgroundColor: Colors.white),
          icon: Icon(
            selected ? Icons.favorite : Icons.favorite_border,
            color: Colors.red,
          ),
          onPressed: () => FavoritesService.toggle(meal),
        );
      },
    );
  }
}