import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:material_ui/material_ui.dart';
import '../screens/recipe_screen.dart';

class NotificationService {
  static final navigatorKey = GlobalKey<NavigatorState>();

  static Future<void> init() async {
    final messaging = FirebaseMessaging.instance;

    FirebaseMessaging.onMessageOpenedApp.listen((_) => _openRandom());
    if (await messaging.getInitialMessage() != null) _openRandom();

    await messaging.requestPermission();
    debugPrint('FCM token: ${await messaging.getToken()}');
  }

  static void _openRandom() {
    navigatorKey.currentState?.push(
      MaterialPageRoute(builder: (_) => const RecipeScreen()),
    );
  }
}