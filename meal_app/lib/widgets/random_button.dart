import 'package:material_ui/material_ui.dart';
import '../screens/recipe_screen.dart';

class RandomButton extends StatelessWidget {
  const RandomButton({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: TextButton.icon(
        style: TextButton.styleFrom(foregroundColor: Colors.white),
        icon: const Icon(Icons.restaurant),
        label: const Text('Random Recipe'),
        onPressed: () => Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => const RecipeScreen()),
        ),
      ),
    );
  }
}