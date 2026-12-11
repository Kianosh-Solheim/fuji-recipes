import 'dart:io';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';

/// Shows Film Lab export progress in an Android notification.
///
/// While an export runs, the notification belongs to a foreground service, so
/// Android keeps the app (and the editor doing the work) running when you
/// switch to another app. When it finishes, a normal notification says where
/// the photo was saved.
class ExportNotifier {
  static const _progressId = 4711;
  static const _doneId = 4712;
  static const _channel = 'film_lab_export';
  static const _channelName = 'Film Lab exports';

  final _plugin = FlutterLocalNotificationsPlugin();
  bool _ready = false;
  bool _foreground = false;

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  Future<void> init() async {
    if (!Platform.isAndroid) return;
    await _plugin.initialize(
      const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
    );
    _ready = true;
  }

  Future<void> requestPermission() async {
    if (_ready) await _android?.requestNotificationsPermission();
  }

  static String _time(int sec) {
    if (sec < 60) return '$sec s';
    return '${sec ~/ 60} min ${(sec % 60).toString().padLeft(2, '0')} s';
  }

  Future<void> update(Map<String, dynamic> p) async {
    if (!_ready) return;
    final state = p['state'] as String? ?? 'working';
    final name = p['name'] as String? ?? 'photo';
    final label = p['label'] as String? ?? '';
    try {
      if (state == 'working') {
        final percent = (p['percent'] as num?)?.round();
        final remaining = (p['remaining'] as num?)?.round();
        final body = [
          label,
          if (percent != null) '$percent %',
          if (remaining != null) 'about ${_time(remaining)} left',
        ].where((s) => s.isNotEmpty).join(' · ');
        final details = AndroidNotificationDetails(
          _channel,
          _channelName,
          channelDescription: 'Progress while Film Lab exports a photo',
          importance: Importance.low,
          priority: Priority.low,
          ongoing: true,
          onlyAlertOnce: true,
          silent: true,
          showProgress: true,
          maxProgress: 100,
          progress: percent ?? 0,
          indeterminate: percent == null,
          category: AndroidNotificationCategory.progress,
        );
        if (!_foreground) {
          _foreground = true;
          await _android?.startForegroundService(
            _progressId,
            'Exporting $name',
            body,
            notificationDetails: details,
            foregroundServiceTypes: {AndroidServiceForegroundType.foregroundServiceTypeDataSync},
          );
        } else {
          await _plugin.show(_progressId, 'Exporting $name', body, NotificationDetails(android: details));
        }
      } else {
        if (_foreground) {
          _foreground = false;
          await _android?.stopForegroundService();
        }
        await _plugin.cancel(_progressId);
        await _plugin.show(
          _doneId,
          state == 'done' ? 'Exported $name' : 'Export failed',
          label,
          const NotificationDetails(
            android: AndroidNotificationDetails(
              _channel,
              _channelName,
              channelDescription: 'Progress while Film Lab exports a photo',
              importance: Importance.defaultImportance,
              priority: Priority.defaultPriority,
            ),
          ),
        );
      }
    } catch (_) {
      // Notifications are a convenience; never let them break an export.
    }
  }
}
