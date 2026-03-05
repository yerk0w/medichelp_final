class ChatMessage {
  final String id;
  final String senderRole;
  final String senderId;
  final String content;
  final ChatAttachment? attachment;
  final DateTime createdAt;
  final DateTime? readAt;

  ChatMessage({
    required this.id,
    required this.senderRole,
    required this.senderId,
    required this.content,
    this.attachment,
    required this.createdAt,
    this.readAt,
  });

  factory ChatMessage.fromJson(Map<String, dynamic> json) {
    return ChatMessage(
      id: json['id'] ?? json['_id'],
      senderRole: json['senderRole'] ?? 'patient',
      senderId: json['senderId'] ?? '',
      content: json['content'] ?? '',
      attachment: json['attachment'] is Map
          ? ChatAttachment.fromJson(
              Map<String, dynamic>.from(json['attachment'] as Map),
            )
          : null,
      createdAt: json['createdAt'] != null
          ? DateTime.parse(json['createdAt'])
          : DateTime.now(),
      readAt: json['readAt'] != null ? DateTime.parse(json['readAt']) : null,
    );
  }
}

class ChatAttachment {
  final String fileName;
  final String mimeType;
  final int size;
  final String? downloadUrl;

  ChatAttachment({
    required this.fileName,
    required this.mimeType,
    required this.size,
    this.downloadUrl,
  });

  factory ChatAttachment.fromJson(Map<String, dynamic> json) {
    return ChatAttachment(
      fileName: json['fileName'] ?? '',
      mimeType: json['mimeType'] ?? 'application/octet-stream',
      size: (json['size'] as num?)?.toInt() ?? 0,
      downloadUrl: json['downloadUrl'] as String?,
    );
  }
}
