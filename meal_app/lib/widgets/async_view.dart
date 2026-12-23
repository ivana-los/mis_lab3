import 'package:flutter/material.dart';

class AsyncView<T> extends StatefulWidget {
  final Future<T> Function() load;
  final Widget Function(T data) builder;

  const AsyncView({super.key, required this.load, required this.builder});

  @override
  State<AsyncView<T>> createState() => _AsyncViewState<T>();
}

class _AsyncViewState<T> extends State<AsyncView<T>> {
  late Future<T> _future = widget.load();

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<T>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snapshot.hasError) {
          return Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('Could not  load. Check internet.'),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => setState(() {
                    _future = widget.load();
                  }),
                  child: const Text('Try again..'),
                ),
              ],
            ),
          );
        }
        return widget.builder(snapshot.data as T);
      },
    );
  }
}