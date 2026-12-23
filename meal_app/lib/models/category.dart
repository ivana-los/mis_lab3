class Category {
  final String name;
  final String image;
  final String description;

  Category({required this.name, required this.image, required this.description});

  factory Category.fromJson(Map<String, dynamic> json) => Category(
    name: json['strCategory'] ?? '',
    image: json['strCategoryThumb'] ?? '',
    description: json['strCategoryDescription'] ?? '',
  );
}