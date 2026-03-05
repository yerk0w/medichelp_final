import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kIsWeb;

class ApiConfig {
  static const String _overrideBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  static String get baseUrl {
    if (_overrideBaseUrl.isNotEmpty) {
      return _overrideBaseUrl;
    }

    if (kIsWeb) {
      return Uri.base.origin;
    }

    if (defaultTargetPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:5001';
    }

    return 'http://localhost:5001';
  }

  static String get register => '$baseUrl/api/register';
  static String get login => '$baseUrl/api/login';
  static String get forgotPassword => '$baseUrl/api/forgot-password';
  static String get resetPassword => '$baseUrl/api/reset-password';
  static String get entries => '$baseUrl/api/entries';
  static String get entriesToday => '$baseUrl/api/entries/today';
  static String get profile => '$baseUrl/api/profile';
  static String get analytics => '$baseUrl/api/analytics';
  static String get courses => '$baseUrl/api/courses';
  static String get insightToday => '$baseUrl/api/insight/today';
  static String get patients => '$baseUrl/api/patients';
  static String get chat => '$baseUrl/api/chat';
  static String get drugs => '$baseUrl/api/drugs';
  static String get adminDoctorRequests => '$baseUrl/api/admin/doctor-requests';
  static String get adminDoctors => '$baseUrl/api/admin/doctors';

  static String courseById(String courseId) => '$baseUrl/api/courses/$courseId';
  static String patientById(String patientId) =>
      '$baseUrl/api/patients/$patientId';
  static String coursesForPatient(String patientId) =>
      '${ApiConfig.courses}?patientId=$patientId';
  static String reportByCourse(String courseId) =>
      '$baseUrl/api/report/$courseId';
  static String medicationByCourse(String courseId) =>
      '$baseUrl/api/courses/$courseId/medications';
  static String updateMedication(String courseId, String medId) =>
      '$baseUrl/api/courses/$courseId/medications/$medId';
  static String approveDoctorRequest(String doctorId) =>
      '$baseUrl/api/admin/doctor-requests/$doctorId/approve';
  static String rejectDoctorRequest(String doctorId) =>
      '$baseUrl/api/admin/doctor-requests/$doctorId/reject';
  static String drugSearch(String query, {int limit = 20}) =>
      '$drugs/search?query=${Uri.encodeQueryComponent(query)}&limit=$limit';

  static const Duration connectionTimeout = Duration(seconds: 30);
  static const Duration receiveTimeout = Duration(seconds: 30);

  static Map<String, String> get defaultHeaders => {
    'Content-Type': 'application/json; charset=UTF-8',
  };

  static Map<String, String> getAuthHeaders(String token) {
    return {...defaultHeaders, 'Authorization': 'Bearer $token'};
  }
}
