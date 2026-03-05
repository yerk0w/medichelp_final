import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:medichelp/models/chat_message.dart';
import 'package:medichelp/services/api_service.dart';
import 'package:medichelp/utils/file_download.dart';
import 'package:open_filex/open_filex.dart';

class ChatScreen extends StatefulWidget {
  final String? patientId;
  final bool isDoctorView;
  final String title;

  const ChatScreen({
    super.key,
    this.patientId,
    required this.isDoctorView,
    required this.title,
  });

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  bool _isLoading = true;
  bool _isSending = false;
  String? _errorMessage;
  final List<ChatMessage> _messages = [];
  final TextEditingController _messageController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  Uint8List? _pickedFileBytes;
  String? _pickedFileName;
  String? _pickedMimeType;
  int _pickedFileSize = 0;

  String? _doctorName;
  String? _patientName;
  bool _isOpeningAttachment = false;

  @override
  void initState() {
    super.initState();
    _loadMessages();
  }

  @override
  void dispose() {
    _messageController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _loadMessages() async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final data = await ApiService.getChatMessages(
        patientId: widget.isDoctorView ? widget.patientId : null,
      );
      final doctor = data['doctor'] as Map<String, dynamic>?;
      final patient = data['patient'] as Map<String, dynamic>?;
      final messagesJson = data['messages'] as List<dynamic>? ?? [];

      final parsedMessages = messagesJson
          .map((json) => ChatMessage.fromJson(json as Map<String, dynamic>))
          .toList();

      setState(() {
        _messages
          ..clear()
          ..addAll(parsedMessages);
        _doctorName = doctor?['name'] as String?;
        _patientName = patient?['name'] as String?;
        _isLoading = false;
      });

      _scrollToBottom();
    } catch (e) {
      setState(() {
        _isLoading = false;
        _errorMessage = 'Не удалось загрузить чат: $e';
      });
    }
  }

  Future<void> _pickAttachment() async {
    if (_isSending) return;

    final result = await FilePicker.platform.pickFiles(
      withData: true,
      type: FileType.any,
    );

    if (result == null || result.files.isEmpty) {
      return;
    }

    final file = result.files.first;
    final bytes = file.bytes;
    if (bytes == null || bytes.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Не удалось прочитать файл')),
        );
      }
      return;
    }

    if (bytes.length > 10 * 1024 * 1024) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Максимальный размер файла: 10 МБ')),
        );
      }
      return;
    }

    setState(() {
      _pickedFileBytes = bytes;
      _pickedFileName = file.name;
      _pickedMimeType = _guessMimeType(file.name);
      _pickedFileSize = file.size;
    });
  }

  void _clearAttachment() {
    setState(() {
      _pickedFileBytes = null;
      _pickedFileName = null;
      _pickedMimeType = null;
      _pickedFileSize = 0;
    });
  }

  Future<void> _sendMessage() async {
    final text = _messageController.text.trim();
    if ((text.isEmpty && _pickedFileBytes == null) || _isSending) {
      return;
    }

    setState(() {
      _isSending = true;
    });

    try {
      final response = await ApiService.sendChatMessage(
        text,
        patientId: widget.isDoctorView ? widget.patientId : null,
        attachment: _pickedFileBytes != null
            ? {
                'fileName': _pickedFileName,
                'mimeType': _pickedMimeType ?? 'application/octet-stream',
                'size': _pickedFileSize,
                'dataBase64': base64Encode(_pickedFileBytes!),
              }
            : null,
      );
      final message = ChatMessage.fromJson(response);
      setState(() {
        _messages.add(message);
        _messageController.clear();
        _isSending = false;
      });
      _clearAttachment();
      _scrollToBottom();
    } catch (e) {
      setState(() {
        _isSending = false;
      });
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('Ошибка отправки: $e')));
      }
    }
  }

  Future<void> _openAttachment(ChatAttachment attachment) async {
    if (_isOpeningAttachment) return;

    final downloadUrl = attachment.downloadUrl;
    if (downloadUrl == null || downloadUrl.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Ссылка на вложение отсутствует')),
        );
      }
      return;
    }

    setState(() {
      _isOpeningAttachment = true;
    });

    try {
      final response = await ApiService.downloadChatAttachment(downloadUrl);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw Exception('Ошибка загрузки: ${response.statusCode}');
      }

      final safeName = attachment.fileName.replaceAll(
        RegExp(r'[\\/:*?"<>|]'),
        '_',
      );

      if (kIsWeb) {
        await downloadBytesForWeb(
          response.bodyBytes,
          fileName: safeName.isEmpty ? 'attachment' : safeName,
          mimeType: attachment.mimeType,
        );
        return;
      }

      final attachmentsDir = Directory(
        '${Directory.systemTemp.path}${Platform.pathSeparator}chat_attachments',
      );
      if (!attachmentsDir.existsSync()) {
        attachmentsDir.createSync(recursive: true);
      }

      final fileName = '${DateTime.now().millisecondsSinceEpoch}_$safeName';
      final file = File(
        '${attachmentsDir.path}${Platform.pathSeparator}$fileName',
      );
      await file.writeAsBytes(response.bodyBytes, flush: true);

      final openResult = await OpenFilex.open(file.path);
      if (openResult.type != ResultType.done) return;
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Не удалось открыть вложение: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _isOpeningAttachment = false;
        });
      }
    }
  }

  void _scrollToBottom() {
    if (!_scrollController.hasClients) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOut,
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final chatTitle = widget.isDoctorView
        ? (_patientName ?? widget.title)
        : (_doctorName ?? widget.title);

    return Scaffold(
      backgroundColor: const Color(0xFFF4F6F8),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        title: Text(
          chatTitle,
          style: GoogleFonts.lato(
            fontWeight: FontWeight.bold,
            color: Colors.black,
          ),
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 16),
            child: Center(
              child: Text(
                widget.isDoctorView ? 'Врач' : 'Пациент',
                style: GoogleFonts.lato(color: Colors.black54),
              ),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: _isLoading
                ? const Center(child: CircularProgressIndicator())
                : _errorMessage != null
                ? _buildErrorView()
                : _messages.isEmpty
                ? _buildEmptyView()
                : ListView.builder(
                    controller: _scrollController,
                    padding: const EdgeInsets.all(16),
                    itemCount: _messages.length,
                    itemBuilder: (context, index) {
                      final message = _messages[index];
                      final isOwn = widget.isDoctorView
                          ? message.senderRole == 'doctor'
                          : message.senderRole == 'patient';
                      return _buildMessageBubble(message, isOwn);
                    },
                  ),
          ),
          _buildInputArea(),
        ],
      ),
    );
  }

  Widget _buildErrorView() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _errorMessage ?? 'Ошибка загрузки',
              textAlign: TextAlign.center,
              style: GoogleFonts.lato(color: Colors.red),
            ),
            const SizedBox(height: 12),
            ElevatedButton(
              onPressed: _loadMessages,
              child: const Text('Повторить'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmptyView() {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.chat_bubble_outline,
              size: 64,
              color: Colors.grey.shade400,
            ),
            const SizedBox(height: 16),
            Text(
              'Пока нет сообщений',
              style: GoogleFonts.lato(
                fontSize: 18,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              widget.isDoctorView
                  ? 'Напишите пациенту, чтобы уточнить самочувствие и ход лечения.'
                  : 'Задайте вопрос врачу или расскажите о самочувствии.',
              textAlign: TextAlign.center,
              style: GoogleFonts.lato(color: Colors.black54, height: 1.4),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildMessageBubble(ChatMessage message, bool isOwn) {
    final alignment = isOwn ? Alignment.centerRight : Alignment.centerLeft;
    final backgroundColor = isOwn ? const Color(0xFF007BFF) : Colors.white;
    final textColor = isOwn ? Colors.white : Colors.black87;

    return Align(
      alignment: alignment,
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        constraints: BoxConstraints(
          maxWidth: MediaQuery.of(context).size.width * 0.78,
        ),
        decoration: BoxDecoration(
          color: backgroundColor,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(18),
            topRight: const Radius.circular(18),
            bottomLeft: Radius.circular(isOwn ? 18 : 4),
            bottomRight: Radius.circular(isOwn ? 4 : 18),
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.05),
              blurRadius: 6,
              offset: const Offset(0, 3),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: isOwn
              ? CrossAxisAlignment.end
              : CrossAxisAlignment.start,
          children: [
            if (message.content.isNotEmpty)
              Text(
                message.content,
                style: GoogleFonts.lato(
                  color: textColor,
                  fontSize: 16,
                  height: 1.4,
                ),
              ),
            if (message.attachment != null)
              Material(
                color: Colors.transparent,
                child: InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: _isOpeningAttachment
                      ? null
                      : () => _openAttachment(message.attachment!),
                  child: Container(
                    margin: EdgeInsets.only(
                      top: message.content.isNotEmpty ? 8 : 0,
                    ),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: isOwn
                          ? Colors.white.withValues(alpha: 0.18)
                          : const Color(0xFFF1F4F8),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.attach_file,
                          size: 16,
                          color: isOwn ? Colors.white : const Color(0xFF007BFF),
                        ),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            '${message.attachment!.fileName} (${_formatFileSize(message.attachment!.size)})',
                            overflow: TextOverflow.ellipsis,
                            style: GoogleFonts.lato(
                              color: textColor,
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Icon(
                          Icons.download,
                          size: 14,
                          color: isOwn ? Colors.white : const Color(0xFF007BFF),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            const SizedBox(height: 6),
            Text(
              _formatTime(message.createdAt),
              style: GoogleFonts.lato(
                color: textColor.withValues(alpha: 0.7),
                fontSize: 12,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildInputArea() {
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
        decoration: const BoxDecoration(
          color: Colors.white,
          boxShadow: [
            BoxShadow(
              color: Color(0x11000000),
              blurRadius: 6,
              offset: Offset(0, -2),
            ),
          ],
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            IconButton(
              onPressed: _isSending ? null : _pickAttachment,
              icon: const Icon(Icons.attach_file),
              color: const Color(0xFF007BFF),
            ),
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (_pickedFileBytes != null)
                    Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEAF3FF),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.insert_drive_file,
                            size: 16,
                            color: Color(0xFF007BFF),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              '${_pickedFileName ?? 'Файл'} (${_formatFileSize(_pickedFileSize)})',
                              overflow: TextOverflow.ellipsis,
                              style: GoogleFonts.lato(
                                fontSize: 13,
                                color: Colors.black87,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          GestureDetector(
                            onTap: _clearAttachment,
                            child: const Icon(
                              Icons.close,
                              size: 16,
                              color: Colors.black54,
                            ),
                          ),
                        ],
                      ),
                    ),
                  TextField(
                    controller: _messageController,
                    textCapitalization: TextCapitalization.sentences,
                    minLines: 1,
                    maxLines: 5,
                    decoration: InputDecoration(
                      hintText: 'Введите сообщение...',
                      hintStyle: GoogleFonts.lato(color: Colors.black45),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                        borderSide: BorderSide(color: Colors.grey.shade300),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                        borderSide: BorderSide(color: Colors.grey.shade300),
                      ),
                      focusedBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                        borderSide: const BorderSide(color: Color(0xFF007BFF)),
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                    ),
                    enabled: !_isSending,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            GestureDetector(
              onTap: _isSending ? null : _sendMessage,
              child: CircleAvatar(
                radius: 26,
                backgroundColor: _isSending
                    ? Colors.grey.shade400
                    : const Color(0xFF007BFF),
                child: _isSending
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(Icons.send, color: Colors.white),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _formatTime(DateTime dateTime) {
    final hours = dateTime.hour.toString().padLeft(2, '0');
    final minutes = dateTime.minute.toString().padLeft(2, '0');
    final day = dateTime.day.toString().padLeft(2, '0');
    final month = dateTime.month.toString().padLeft(2, '0');
    return '$day.$month $hours:$minutes';
  }

  String _formatFileSize(int bytes) {
    if (bytes >= 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    if (bytes >= 1024) {
      return '${(bytes / 1024).toStringAsFixed(1)} KB';
    }
    return '$bytes B';
  }

  String _guessMimeType(String fileName) {
    final lower = fileName.toLowerCase();
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.txt')) return 'text/plain';
    if (lower.endsWith('.doc')) return 'application/msword';
    if (lower.endsWith('.docx')) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
    if (lower.endsWith('.xlsx')) {
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    if (lower.endsWith('.zip')) return 'application/zip';
    return 'application/octet-stream';
  }
}
