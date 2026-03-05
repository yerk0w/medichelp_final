import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:medichelp/models/course_model.dart';
import 'package:medichelp/services/api_service.dart';

class EntryFormScreen extends StatefulWidget {
  const EntryFormScreen({super.key});

  @override
  State<EntryFormScreen> createState() => _EntryFormScreenState();
}

class _EntryFormScreenState extends State<EntryFormScreen> {
  final _notesController = TextEditingController();
  final _symptomController = TextEditingController();

  final DateTime _selectedDate = DateTime.now();

  List<Course> _courses = [];
  String? _selectedCourseId;
  String? _selectedCourseMainSymptom;
  List<_MedicationPlanItem> _medicationPlan = [];
  Map<String, bool> _medicationsTaken = {};

  List<String> _symptoms = [];
  final List<String> _lifestyleTags = [
    'стресс',
    'плохой сон',
    'тренировка',
    'кофе',
    'алкоголь',
    'переедание',
  ];
  final Set<String> _selectedLifestyleTags = {};

  bool _isLoadingCourses = true;
  bool _isLoadingMedications = false;
  bool _isSaving = false;

  @override
  void initState() {
    super.initState();
    _loadCourses();
  }

  Future<void> _loadCourses() async {
    setState(() {
      _isLoadingCourses = true;
    });

    try {
      final dynamic coursesData = await ApiService.getCourses();
      if (coursesData is List) {
        setState(() {
          _courses = coursesData.map((c) => Course.fromJson(c)).toList();
          _isLoadingCourses = false;
        });
      } else {
        setState(() {
          _courses = [];
          _isLoadingCourses = false;
        });
      }
    } catch (e) {
      setState(() {
        _isLoadingCourses = false;
        _courses = [];
      });
      _showErrorDialog('Ошибка загрузки курсов: $e');
    }
  }

  Future<void> _loadCourseMedications(String courseId) async {
    setState(() {
      _isLoadingMedications = true;
    });

    try {
      final courseData = await ApiService.getCourseById(courseId);
      final List<dynamic> medications =
          courseData['medications'] as List<dynamic>;

      final plan = medications
          .map((m) => Medication.fromJson(Map<String, dynamic>.from(m as Map)))
          .expand((med) {
            if (med.schedule.isEmpty) {
              return [
                _MedicationPlanItem(
                  key: '${med.id}__0',
                  medId: med.id,
                  name: med.name,
                  dosage: med.dosage,
                  timeLabel: '',
                  locked: false,
                ),
              ];
            }
            return med.schedule.asMap().entries.map(
              (entry) => _MedicationPlanItem(
                key: '${med.id}__${entry.key}',
                medId: med.id,
                name: med.name,
                dosage: med.dosage,
                timeLabel: entry.value,
                locked: _isFutureLocked(entry.value),
              ),
            );
          })
          .toList();

      final taken = <String, bool>{};
      for (final item in plan) {
        taken[item.key] = false;
      }

      setState(() {
        _medicationPlan = plan;
        _medicationsTaken = taken;
        _isLoadingMedications = false;
      });
    } catch (e) {
      setState(() {
        _isLoadingMedications = false;
      });
      _showErrorDialog('Ошибка загрузки лекарств: $e');
    }
  }

  bool _isFutureLocked(String slot) {
    final match = RegExp(
      r'^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$',
    ).firstMatch(slot);
    if (match == null) {
      return false;
    }

    final startHour = int.tryParse(match.group(1) ?? '');
    final startMinute = int.tryParse(match.group(2) ?? '');
    if (startHour == null || startMinute == null) {
      return false;
    }

    final now = DateTime.now();
    final nowMinutes = now.hour * 60 + now.minute;
    final startMinutes = startHour * 60 + startMinute;
    return nowMinutes < startMinutes;
  }

  void _addSymptom() {
    final value = _symptomController.text.trim();
    if (value.isEmpty) return;

    setState(() {
      _symptoms.add(value);
      _symptomController.clear();
    });
  }

  void _removeSymptom(String symptom) {
    setState(() {
      _symptoms.remove(symptom);
    });
  }

  void _addCourseMainSymptom() {
    final value = _selectedCourseMainSymptom?.trim();
    if (value == null || value.isEmpty) return;
    if (_symptoms.contains(value)) return;

    setState(() {
      _symptoms.add(value);
    });
  }

  Future<void> _saveEntry() async {
    if (_selectedCourseId == null) {
      _showErrorDialog('Выберите курс лечения');
      return;
    }

    setState(() {
      _isSaving = true;
    });

    try {
      final medicationsTaken = _medicationsTaken.entries.map((entry) {
        final item = _medicationPlan.firstWhere((x) => x.key == entry.key);
        return {
          'medId': item.medId,
          'scheduleSlot': item.timeLabel,
          'status': entry.value ? 'taken' : 'skipped',
        };
      }).toList();

      final entryData = {
        'entryDate': _selectedDate.toIso8601String(),
        'courseId': _selectedCourseId,
        'medicationsTaken': medicationsTaken,
        'symptoms': _symptoms,
        'symptomTags': _symptoms,
        'lifestyleTags': _selectedLifestyleTags.toList(),
        'notes': _notesController.text,
      };

      await ApiService.createEntry(entryData);

      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Запись успешно сохранена'),
          backgroundColor: Colors.green,
        ),
      );
      Navigator.of(context).pop();
    } catch (e) {
      _showErrorDialog('Ошибка сохранения: $e');
    } finally {
      if (mounted) {
        setState(() {
          _isSaving = false;
        });
      }
    }
  }

  void _showErrorDialog(String message) {
    if (!mounted) return;
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Ошибка'),
        content: Text(message),
        actions: [
          TextButton(
            child: const Text('OK'),
            onPressed: () => Navigator.of(ctx).pop(),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Новая запись',
              style: GoogleFonts.lato(
                color: Colors.black,
                fontWeight: FontWeight.bold,
                fontSize: 18,
              ),
            ),
            Text(
              DateFormat('d MMMM y, HH:mm', 'ru').format(_selectedDate),
              style: GoogleFonts.lato(
                fontSize: 14,
                fontWeight: FontWeight.w400,
                color: Colors.black54,
              ),
            ),
          ],
        ),
        backgroundColor: Colors.white,
        elevation: 0,
        iconTheme: const IconThemeData(color: Colors.black),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16.0),
        children: [
          _buildSectionTitle('Курс лечения'),
          _buildCourseDropdown(),
          const SizedBox(height: 24),
          if (_selectedCourseId != null) ...[
            _buildSectionTitle('Прием лекарств'),
            _buildMedicationsList(),
            const SizedBox(height: 24),
          ],
          _buildSectionTitle('Симптомы сегодня'),
          _buildCourseMainSymptomHint(),
          const SizedBox(height: 12),
          _buildSymptomInput(),
          const SizedBox(height: 12),
          _buildSymptomsChips(),
          const SizedBox(height: 24),
          _buildSectionTitle('Образ жизни'),
          const SizedBox(height: 12),
          _buildChoiceChipGroup(_lifestyleTags, _selectedLifestyleTags),
          const SizedBox(height: 24),
          _buildSectionTitle('Дополнительные заметки'),
          const SizedBox(height: 12),
          _buildNotesTextField(),
        ],
      ),
      bottomNavigationBar: Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        child: ElevatedButton(
          onPressed: _isSaving ? null : _saveEntry,
          style: ElevatedButton.styleFrom(
            backgroundColor: const Color(0xFF007BFF),
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 16),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          child: _isSaving
              ? const CircularProgressIndicator(color: Colors.white)
              : const Text('Сохранить запись'),
        ),
      ),
    );
  }

  Widget _buildSectionTitle(String title) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12.0),
      child: Text(
        title,
        style: GoogleFonts.lato(
          textStyle: const TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w600,
            color: Colors.black87,
          ),
        ),
      ),
    );
  }

  Widget _buildCourseDropdown() {
    if (_isLoadingCourses) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_courses.isEmpty) {
      return Card(
        color: Colors.white,
        child: Padding(
          padding: const EdgeInsets.all(16.0),
          child: Text(
            'Нет доступных курсов',
            style: GoogleFonts.lato(color: Colors.grey),
          ),
        ),
      );
    }

    return DropdownButtonFormField<String>(
      initialValue: _selectedCourseId,
      decoration: InputDecoration(
        filled: true,
        fillColor: Colors.grey.shade100,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide.none,
        ),
      ),
      hint: Text('Выберите курс', style: GoogleFonts.lato()),
      items: _courses
          .map(
            (course) => DropdownMenuItem<String>(
              value: course.id,
              child: Text(course.name, style: GoogleFonts.lato()),
            ),
          )
          .toList(),
      onChanged: (newValue) {
        if (newValue == null) return;
        final selectedCourse = _courses.firstWhere(
          (course) => course.id == newValue,
        );
        setState(() {
          _selectedCourseId = newValue;
          _selectedCourseMainSymptom = selectedCourse.mainSymptom;
          _symptoms = [];
        });
        _loadCourseMedications(newValue);
      },
    );
  }

  Widget _buildCourseMainSymptomHint() {
    if (_selectedCourseId == null) return const SizedBox.shrink();

    final symptom = _selectedCourseMainSymptom?.trim() ?? '';
    if (symptom.isEmpty) return const SizedBox.shrink();

    final alreadyAdded = _symptoms.contains(symptom);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFFEAF3FF),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFBBD8FF)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info_outline, color: Color(0xFF007BFF), size: 20),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Основной симптом из курса: $symptom',
              style: GoogleFonts.lato(
                color: const Color(0xFF144A8A),
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          TextButton(
            onPressed: alreadyAdded ? null : _addCourseMainSymptom,
            child: Text(alreadyAdded ? 'Добавлено' : 'Добавить'),
          ),
        ],
      ),
    );
  }

  Widget _buildMedicationsList() {
    if (_isLoadingMedications) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_medicationPlan.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 16.0),
        child: Text(
          'В этом курсе нет лекарств',
          style: GoogleFonts.lato(color: Colors.grey),
        ),
      );
    }

    return Column(
      children: _medicationPlan.map((item) {
        final subtitleText = item.timeLabel.isEmpty
            ? 'Без временного окна'
            : 'Окно: ${item.timeLabel}';

        return CheckboxListTile(
          title: Text(
            '${item.name} (${item.dosage})',
            style: GoogleFonts.lato(fontSize: 16),
          ),
          subtitle: Text(
            item.locked ? '$subtitleText • еще рано' : subtitleText,
            style: GoogleFonts.lato(fontSize: 14, color: Colors.grey),
          ),
          value: _medicationsTaken[item.key] ?? false,
          onChanged: item.locked
              ? null
              : (value) {
                  setState(() {
                    _medicationsTaken[item.key] = value ?? false;
                  });
                },
          secondary: item.locked
              ? const Icon(Icons.lock_clock, size: 16, color: Colors.grey)
              : null,
          activeColor: const Color(0xFF007BFF),
          contentPadding: EdgeInsets.zero,
        );
      }).toList(),
    );
  }

  Widget _buildSymptomInput() {
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: _symptomController,
            decoration: InputDecoration(
              hintText: 'Введите симптом...',
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide(color: Colors.grey.shade300),
              ),
            ),
            onSubmitted: (_) => _addSymptom(),
          ),
        ),
        const SizedBox(width: 8),
        ElevatedButton(
          onPressed: _addSymptom,
          style: ElevatedButton.styleFrom(
            backgroundColor: const Color(0xFF007BFF),
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          ),
          child: Text('Добавить', style: GoogleFonts.lato(color: Colors.white)),
        ),
      ],
    );
  }

  Widget _buildSymptomsChips() {
    if (_symptoms.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 8.0),
        child: Text(
          'Нет добавленных симптомов',
          style: GoogleFonts.lato(color: Colors.grey),
        ),
      );
    }

    return Wrap(
      spacing: 8.0,
      runSpacing: 8.0,
      children: _symptoms
          .map(
            (symptom) => Chip(
              label: Text(symptom, style: GoogleFonts.lato()),
              deleteIcon: const Icon(Icons.close, size: 18),
              onDeleted: () => _removeSymptom(symptom),
              backgroundColor: const Color(0xFF007BFF).withValues(alpha: 0.1),
              deleteIconColor: const Color(0xFF007BFF),
            ),
          )
          .toList(),
    );
  }

  Widget _buildNotesTextField() {
    return TextField(
      controller: _notesController,
      decoration: InputDecoration(
        hintText: 'Добавьте детали о вашем самочувствии...',
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: Colors.grey.shade300),
        ),
      ),
      maxLines: 4,
    );
  }

  Widget _buildChoiceChipGroup(List<String> tags, Set<String> selectedTags) {
    return Wrap(
      spacing: 8.0,
      runSpacing: 8.0,
      children: tags.map((tag) {
        final isSelected = selectedTags.contains(tag);
        return ChoiceChip(
          label: Text(
            '#$tag',
            style: GoogleFonts.lato(
              color: isSelected
                  ? const Color(0xFF007BFF)
                  : Colors.grey.shade700,
            ),
          ),
          selected: isSelected,
          onSelected: (selected) {
            setState(() {
              if (selected) {
                selectedTags.add(tag);
              } else {
                selectedTags.remove(tag);
              }
            });
          },
          backgroundColor: Colors.white,
          selectedColor: const Color(0xFF007BFF).withValues(alpha: 0.1),
          shape: StadiumBorder(
            side: BorderSide(
              color: isSelected
                  ? const Color(0xFF007BFF).withValues(alpha: 0.5)
                  : Colors.grey.shade300,
            ),
          ),
        );
      }).toList(),
    );
  }

  @override
  void dispose() {
    _notesController.dispose();
    _symptomController.dispose();
    super.dispose();
  }
}

class _MedicationPlanItem {
  final String key;
  final String medId;
  final String name;
  final String dosage;
  final String timeLabel;
  final bool locked;

  const _MedicationPlanItem({
    required this.key,
    required this.medId,
    required this.name,
    required this.dosage,
    required this.timeLabel,
    required this.locked,
  });
}
