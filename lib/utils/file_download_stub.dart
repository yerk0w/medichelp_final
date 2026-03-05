import 'dart:typed_data';

Future<void> downloadBytesForWeb(
  Uint8List bytes, {
  required String fileName,
  required String mimeType,
}) async {
  throw UnsupportedError('Web download is only available in browser builds.');
}
