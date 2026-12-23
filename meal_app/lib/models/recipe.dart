class Recipe {
  final String name;
  final String image;
  final String instructions;
  final String youtube;
  final List<String> ingredients;

  Recipe({
    required this.name,
    required this.image,
    required this.instructions,
    required this.youtube,
    required this.ingredients,
  });

  factory Recipe.fromJson(Map<String, dynamic> json) {
    final ingredients = <String>[];
    for (var i = 1; i <= 20; i++) {
      final name = (json['strIngredient$i'] ?? '').toString().trim();
      final measure = (json['strMeasure$i'] ?? '').toString().trim();
      if (name.isNotEmpty) {
        ingredients.add(measure.isEmpty ? name : '$name ($measure)');
      }
    }
    return Recipe(
      name: json['strMeal'] ?? '',
      image: json['strMealThumb'] ?? '',
      instructions: json['strInstructions'] ?? '',
      youtube: json['strYoutube'] ?? '',
      ingredients: ingredients,
    );
  }
}