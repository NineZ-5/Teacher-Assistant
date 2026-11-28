/* ═══════════════════════════════════════════════════════════
   src/reports.js — إنشاء التقارير النصية وتصدير Word والتقارير الشهرية
   ═══════════════════════════════════════════════════════════ */

import { normalize, escapeHtml, escapeAttr, showNotify } from './utils.js';
import { data } from './storage.js';
import { getTeacherTimezone, convertTimeBetweenTimezones } from './timezone.js';
import {
  REPORT_I18N,
  translateSurahName,
  translateLessonOrder,
  translateLevel,
  translateDuration,
  translateStandardRowType,
  translateTextsOnline,
  callGeminiGenerateJson
} from './i18n.js';

export function durationToWords(durInput){
  var d = parseInt(durInput);
  if(!d || d <= 0) return 'غير محددة';
  var h = Math.floor(d/60), m = d%60;
  var parts = [];
  if(h>0){ if(h===1) parts.push('ساعة'); else if(h===2) parts.push('ساعتان'); else if(h>=3 && h<=10) parts.push(h+' ساعات'); else parts.push(h+' ساعة'); }
  if(m>0) parts.push(m+' دقيقة');
  return parts.join(' و ');
}

export function cleanGroupName(name){
  if(!name) return '';
  return name.replace(/\s*[-–—]\s*\d+\s*$/, '').replace(/\s*\(\d+\)\s*$/, '').trim();
}

export function getSubjectLabel(){
  var subs = window.currentSubjects || { quran: true, arabic: false, islamic: false };
  var a = [];
  if (subs.quran) a.push('القرآن الكريم');
  if (subs.arabic) a.push('اللغة العربية');
  if (subs.islamic) a.push('العلوم الشرعية');
  return a.join(' و ');
}

export function getActiveSuffixes(section, type, grpObj, studentObj){
  var r = [];
  var currentHiddenStaticIds = window.currentHiddenStaticIds || [];
  function check(texts){
    if(!texts) return;
    texts.forEach(function(t){
      if(t.mode === 'suffix' && t.section === section && t.targetType === type && currentHiddenStaticIds.indexOf(t.id) === -1) r.push(t);
    });
  }
  if(grpObj && grpObj.reportSettings) check(grpObj.reportSettings.staticTexts);
  if(studentObj && studentObj.staticTexts) check(studentObj.staticTexts);
  return r;
}

export function getActiveFullTexts(section, subject, grpObj, studentObj){
  var r = [];
  var currentHiddenStaticIds = window.currentHiddenStaticIds || [];
  function check(texts){
    if(!texts) return;
    texts.forEach(function(t){
      if(t.mode === 'full' && t.section === section && (t.subject === subject || !t.subject) && currentHiddenStaticIds.indexOf(t.id) === -1) r.push(t);
    });
  }
  if(grpObj && grpObj.reportSettings) check(grpObj.reportSettings.staticTexts);
  if(studentObj && studentObj.staticTexts) check(studentObj.staticTexts);
  return r;
}

export function getRowText(row, customType, lang, onlineMap){
  var isEn = lang === 'en';
  onlineMap = onlineMap || {};
  var isFreeText = row.classList && row.classList.contains('free-text-row');
  var rawType = row.querySelector('.row-type-select').value;
  var type = customType || (isEn ? (translateStandardRowType(rawType, 'en') || onlineMap[rawType] || rawType) : rawType);
  if(isFreeText){
    var txt = (row.querySelector('.free-text-input') || {}).value || '';
    if(!txt.trim()) return '';
    var outTxt = isEn ? (onlineMap[txt.trim()] || txt) : txt;
    return '⏺ ' + type + ' ' + outTxt;
  }
  var rangeSel = row.querySelector('.range-type-select');
  var rt = rangeSel ? rangeSel.value : 'ayat';
  var surah = row.querySelector('.main-surah').value;
  if(!surah) return '';

  if(rt === 'surahs'){
    var ts = row.querySelector('.to-surah');
    var toSurah = ts ? ts.value : '';
    if(isEn){
      var sEn = translateSurahName(surah, 'en');
      var tEn = toSurah ? translateSurahName(toSurah, 'en') : '';
      if(toSurah && toSurah !== surah) return '⏺ ' + type + ' from Surah ' + sEn + ' to Surah ' + tEn;
      return '⏺ ' + type + ' Surah ' + sEn + ' (Full Surah)';
    }
    if(toSurah && toSurah !== surah) return '⏺ ' + type + ' من سورة ' + surah + ' إلى سورة ' + toSurah;
    return '⏺ ' + type + ' سورة ' + surah + ' كاملة';
  }

  var from = row.querySelector('.from-aya').value;
  var to = row.querySelector('.to-aya').value;
  var qData = window.quranData || {};
  var max = qData[surah];
  var text = '';
  var isReading = rawType.indexOf('قراءة') !== -1;
  if(from && to && parseInt(from) > parseInt(to)) return '';
  if(isEn){
    var surahEn = translateSurahName(surah, 'en');
    if(to && parseInt(to) === max){
      if(from && parseInt(from) > 1) text = ', from Ayah ' + from + ' to the end';
      else text = isReading ? ' to the end' : ' (Full Surah)';
    } else {
      if(from && to) text = ', Ayah ' + from + ' to ' + to;
      else if(from) text = ', from Ayah ' + from;
      else if(to) text = ', up to Ayah ' + to;
    }
    return '⏺ ' + type + ' Surah ' + surahEn + text;
  }
  if(to && parseInt(to) === max){
    if(from && parseInt(from) > 1) text = ' من الآية ' + from + ' إلى آخرها';
    else text = isReading ? ' إلى آخرها' : ' كلها';
  } else {
    if(from) text += ' من الآية ' + from;
    if(to) text += ' حتى الآية ' + to;
  }
  return '⏺ ' + type + ' سورة ' + surah + text;
}

export function buildQuranSection(card, sectionType, grpObj, studentObj, lang, onlineMap){
  var isEn = lang === 'en';
  onlineMap = onlineMap || {};
  var isStudy = sectionType === 'study';
  var containerSel = isStudy ? '.study-rows-container' : '.homework-rows-container';
  var rows = card.querySelectorAll(containerSel + ' .row-item');
  var lines = []; var counts = {}, cur = {};
  rows.forEach(function(r){ var t = r.querySelector('.row-type-select').value; counts[t]=(counts[t]||0)+1; cur[t]=1; });
  rows.forEach(function(r){
    var bt = r.querySelector('.row-type-select').value;
    var dt = isEn ? (translateStandardRowType(bt, 'en') || onlineMap[bt] || bt) : bt;
    if(counts[bt]>1) dt = dt + ' (' + (cur[bt]++) + ')';
    var l = getRowText(r, dt, lang, onlineMap);
    if(l){
      getActiveSuffixes(sectionType, bt, grpObj, studentObj).forEach(function(sfx){
        var stxt = isEn ? (onlineMap[(sfx.text || '').trim()] || sfx.text) : sfx.text;
        l += ' ' + stxt;
      });
      lines.push(l);
    }
  });
  var fulls = getActiveFullTexts(sectionType, 'quran', grpObj, studentObj);
  if(!lines.length && !fulls.length) return '';
  var out = (isEn ? REPORT_I18N.en.quran : 'القرآن الكريم') + ':\n';
  if(lines.length) out += lines.join('\n') + '\n';
  fulls.forEach(function(ft){
    var ftxt = isEn ? (onlineMap[(ft.text || '').trim()] || ft.text) : ft.text;
    out += '⏺ ' + ftxt + '\n';
  });
  return out;
}

export function buildFreeTextSection(card, sectionType, subjectKey, title, grpObj, studentObj, lang, onlineMap){
  var isEn = lang === 'en';
  onlineMap = onlineMap || {};
  var isStudy = sectionType === 'study';
  var cls = subjectKey === 'arabic' ? 'arabic' : 'islamic';
  var containerSel = isStudy ? '.study-' + cls + '-rows-container' : '.homework-' + cls + '-rows-container';
  var rows = card.querySelectorAll(containerSel + ' .arabic-row');
  var lines = [];
  rows.forEach(function(r){
    var v = r.querySelector('.arabic-input').value.trim();
    if(v){
      var tv = isEn ? (onlineMap[v] || v) : v;
      lines.push('⏺ ' + tv);
    }
  });
  var fulls = getActiveFullTexts(sectionType, subjectKey, grpObj, studentObj);
  if(!lines.length && !fulls.length) return '';
  var out = title + ':\n';
  if(lines.length) out += lines.join('\n') + '\n';
  fulls.forEach(function(ft){
    var ftxt = isEn ? (onlineMap[(ft.text || '').trim()] || ft.text) : ft.text;
    out += '⏺ ' + ftxt + '\n';
  });
  return out;
}

export function generateReportText(){
  var currentSubjects = window.currentSubjects || { quran: true, arabic: false, islamic: false };
  var groupRaw = document.getElementById('groupName').value;
  var group = cleanGroupName(groupRaw);
  var teacher = document.getElementById('teacherName').value;
  var teacherGender = (data.settings && data.settings.teacherGender) || 'male';
  var dateInput = document.getElementById('reportDate').value;
  var date = dateInput ? dateInput.split('-').reverse().join('/') : '';
  var lesson = document.getElementById('lessonOrder').value;
  var dur = durationToWords(document.getElementById('duration').value);
  var subjLabel = getSubjectLabel();
  var grpObj = data.groups.find(function(g){ return normalize(g.name) === normalize(groupRaw.trim()); });
  var groupConstants = grpObj ? (grpObj.constants || []) : [];
  
  var report = '╔══════════════════════════╗\n';
  report += '   📚 تقرير حصة\n';
  report += '╚══════════════════════════╝\n\n';
  report += '🏫 المجموعة: ' + group + '\n';
  report += '📅 التاريخ: ' + date + '\n';
  report += '📖 الحصة: ' + lesson + '\n';
  report += '⏱️ المدة: ' + dur + '\n';
  report += '📚 المادة: ' + subjLabel + '\n';
  
  groupConstants.forEach(function(c){
    if(c.key && c.value && normalize(c.key) !== 'المراجع' && normalize(c.key) !== 'مواعيد الأسرة'){
      report += '🔹 ' + c.key + ' : ' + c.value + '\n';
    }
  });
  report += '\n';
  
  var cards = document.querySelectorAll('.student-card');
  var attLabelsMale = window.ATT_LABELS || { present:'حاضر', excused:'غائب بعذر', absent:'غائب بدون عذر' };
  var attLabelsFemale = { present:'حاضرة', excused:'غائبة بعذر', absent:'غائبة بدون عذر' };
  
  for(var i=0; i<cards.length; i++){
    var card = cards[i];
    var name = card.querySelector('.student-name').value || '(بدون اسم)';
    var att = card.querySelector('.student-attendance').value;
    var studentObj = null;
    if(grpObj){ studentObj = data.students.find(function(s){ return s.groupId === grpObj.id && normalize(s.name) === normalize(name); }); }
    var cardGenderEl = card.querySelector('.student-gender');
    var studentGender = (cardGenderEl && cardGenderEl.value) || (studentObj && studentObj.gender) || 'male';
    var attLabels = studentGender === 'female' ? attLabelsFemale : attLabelsMale;
    var studentPrefix = studentGender === 'female' ? 'الطالبة: ' : 'الطالب: ';
    
    report += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
    report += '👤 ' + studentPrefix + name + ' | ' + (att === 'present' ? '✅ ' : '❌ ') + attLabels[att] + '\n';
    report += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
    
    if(att !== 'present'){ 
      report += '\n'; 
      continue; 
    }
    
    var studentConstants = studentObj ? (studentObj.constants || []) : [];
    var notesEl = card.querySelector('.student-notes');
    var notes = notesEl ? (notesEl.value || '').trim() : '';
    
    var studyText = '';
    if(currentSubjects.quran) studyText += buildQuranSection(card, 'study', grpObj, studentObj);
    if(currentSubjects.arabic) studyText += buildFreeTextSection(card, 'study', 'arabic', 'اللغة العربية', grpObj, studentObj);
    if(currentSubjects.islamic) studyText += buildFreeTextSection(card, 'study', 'islamic', 'العلوم الشرعية', grpObj, studentObj);
    
    if (studyText.trim()) {
      report += '📖 دراسة اليوم:\n' + studyText + '\n';
    }
    
    var homeText = '';
    if(currentSubjects.quran) homeText += buildQuranSection(card, 'homework', grpObj, studentObj);
    if(currentSubjects.arabic) homeText += buildFreeTextSection(card, 'homework', 'arabic', 'اللغة العربية', grpObj, studentObj);
    if(currentSubjects.islamic) homeText += buildFreeTextSection(card, 'homework', 'islamic', 'العلوم الشرعية', grpObj, studentObj);
    
    if (homeText.trim()) {
      report += '📝 المطلوب (الواجب):\n' + homeText + '\n';
    }
    
    report += '⭐ المستوى: ' + ((card.querySelector('.student-level')||{}).value || 'ممتاز') + '\n';
    if(notes) report += '📌 ملاحظات: ' + notes + '\n';
    if(studentConstants.length){ 
      studentConstants.forEach(function(c){ 
        if(c.key && c.value) report += '🔸 ' + c.key + ' : ' + c.value + '\n'; 
      }); 
    }
    report += '\n';
  }
  
  if(teacher.trim() !== '') {
    var teacherPrefix = teacherGender === 'female' ? '👩🏫 المعلمة: ' : '👨🏫 المعلم: ';
    report += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
    report += teacherPrefix + teacher + '\n';
  }
  return report;
}

export async function generateReportTextAsync(lang){
  if(lang !== 'en') return { text: generateReportText(), meta: { missingKey: false, offline: false, failed: false } };

  var t = REPORT_I18N.en;
  var currentSubjects = window.currentSubjects || { quran: true, arabic: false, islamic: false };
  var groupRaw = document.getElementById('groupName').value;
  var group = cleanGroupName(groupRaw);
  var teacher = document.getElementById('teacherName').value;
  var teacherGender = (data.settings && data.settings.teacherGender) || 'male';
  var dateInput = document.getElementById('reportDate').value;
  var date = dateInput ? dateInput.split('-').reverse().join('/') : '';
  var lesson = translateLessonOrder(document.getElementById('lessonOrder').value, 'en');
  var dur = translateDuration(document.getElementById('duration').value, 'en');
  var subjParts = [];
  if(currentSubjects.quran) subjParts.push(t.quran);
  if(currentSubjects.arabic) subjParts.push(t.arabic);
  if(currentSubjects.islamic) subjParts.push(t.islamic);
  var subjLabel = subjParts.join(' & ');

  var grpObj = data.groups.find(function(g){ return normalize(g.name) === normalize(groupRaw.trim()); });
  var groupConstants = grpObj ? (grpObj.constants || []) : [];

  var stringsToTranslate = [];
  if(group) stringsToTranslate.push(group);
  if(teacher.trim()) stringsToTranslate.push(teacher.trim());
  groupConstants.forEach(function(c){
    if(c.key && c.value && normalize(c.key) !== 'المراجع' && normalize(c.key) !== 'مواعيد الأسرة'){
      stringsToTranslate.push(c.key);
      stringsToTranslate.push(c.value);
    }
  });

  var cards = document.querySelectorAll('.student-card');
  var cardInfos = [];
  for(var i = 0; i < cards.length; i++){
    var card = cards[i];
    var rawName = card.querySelector('.student-name').value || '';
    if(rawName.trim()) stringsToTranslate.push(rawName.trim());
    var att = card.querySelector('.student-attendance').value;
    var studentObj = null;
    if(grpObj){ studentObj = data.students.find(function(s){ return s.groupId === grpObj.id && normalize(s.name) === normalize(rawName); }); }
    cardInfos.push({ card: card, rawName: rawName, att: att, studentObj: studentObj });

    if(att !== 'present') continue;

    if(currentSubjects.quran){
      ['study', 'homework'].forEach(function(sec){
        var cSel = sec === 'study' ? '.study-rows-container' : '.homework-rows-container';
        card.querySelectorAll(cSel + ' .row-item').forEach(function(r){
          var bt = r.querySelector('.row-type-select').value;
          if(bt && !translateStandardRowType(bt, 'en')) stringsToTranslate.push(bt);
          if(r.classList && r.classList.contains('free-text-row')){
            var fTxt = ((r.querySelector('.free-text-input') || {}).value || '').trim();
            if(fTxt) stringsToTranslate.push(fTxt);
          }
          getActiveSuffixes(sec, bt, grpObj, studentObj).forEach(function(sfx){
            if(sfx.text && sfx.text.trim()) stringsToTranslate.push(sfx.text.trim());
          });
        });
        getActiveFullTexts(sec, 'quran', grpObj, studentObj).forEach(function(ft){
          if(ft.text && ft.text.trim()) stringsToTranslate.push(ft.text.trim());
        });
      });
    }
    if(currentSubjects.arabic){
      ['.study-arabic-rows-container', '.homework-arabic-rows-container'].forEach(function(sel, idx){
        card.querySelectorAll(sel + ' .arabic-row').forEach(function(r){
          var v = r.querySelector('.arabic-input').value.trim();
          if(v) stringsToTranslate.push(v);
        });
        getActiveFullTexts(idx === 0 ? 'study' : 'homework', 'arabic', grpObj, studentObj).forEach(function(ft){
          if(ft.text && ft.text.trim()) stringsToTranslate.push(ft.text.trim());
        });
      });
    }
    if(currentSubjects.islamic){
      ['.study-islamic-rows-container', '.homework-islamic-rows-container'].forEach(function(sel, idx){
        card.querySelectorAll(sel + ' .arabic-row').forEach(function(r){
          var v = r.querySelector('.arabic-input').value.trim();
          if(v) stringsToTranslate.push(v);
        });
        getActiveFullTexts(idx === 0 ? 'study' : 'homework', 'islamic', grpObj, studentObj).forEach(function(ft){
          if(ft.text && ft.text.trim()) stringsToTranslate.push(ft.text.trim());
        });
      });
    }

    var notesEl = card.querySelector('.student-notes');
    var notes = notesEl ? (notesEl.value || '').trim() : '';
    if(notes) stringsToTranslate.push(notes);

    var studentConstants = studentObj ? (studentObj.constants || []) : [];
    studentConstants.forEach(function(c){
      if(c.key && c.value){
        stringsToTranslate.push(c.key);
        stringsToTranslate.push(c.value);
      }
    });
  }

  var res = await translateTextsOnline(stringsToTranslate, 'en');
  var map = res.map || {};

  var groupEn = group ? (map[group] || group) : '';
  var report = '╔══════════════════════════╗\n';
  report += '   📚 ' + t.lessonReportTitle + '\n';
  report += '╚══════════════════════════╝\n\n';
  report += '🏫 ' + t.group + ': ' + groupEn + '\n';
  report += '📅 ' + t.date + ': ' + date + '\n';
  report += '📖 ' + t.lesson + ': ' + lesson + '\n';
  report += '⏱️ ' + t.duration + ': ' + dur + '\n';
  report += '📚 ' + t.subject + ': ' + subjLabel + '\n';

  groupConstants.forEach(function(c){
    if(c.key && c.value && normalize(c.key) !== 'المراجع' && normalize(c.key) !== 'مواعيد الأسرة'){
      var tk = map[String(c.key).trim()] || c.key;
      var tv = map[String(c.value).trim()] || c.value;
      report += '🔹 ' + tk + ' : ' + tv + '\n';
    }
  });
  report += '\n';

  cardInfos.forEach(function(info){
    var card = info.card;
    var att = info.att;
    var studentObj = info.studentObj;
    var displayName = info.rawName.trim() ? (map[info.rawName.trim()] || info.rawName.trim()) : '(No name)';
    var attLabel = (t.att && t.att[att]) || att;

    report += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
    report += '👤 ' + t.student + ': ' + displayName + ' | ' + (att === 'present' ? '✅ ' : '❌ ') + attLabel + '\n';
    report += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';

    if(att !== 'present'){
      report += '\n';
      return;
    }

    var studentConstants = studentObj ? (studentObj.constants || []) : [];
    var notesEl = card.querySelector('.student-notes');
    var notes = notesEl ? (notesEl.value || '').trim() : '';

    var studyText = '';
    if(currentSubjects.quran) studyText += buildQuranSection(card, 'study', grpObj, studentObj, 'en', map);
    if(currentSubjects.arabic) studyText += buildFreeTextSection(card, 'study', 'arabic', t.arabic, grpObj, studentObj, 'en', map);
    if(currentSubjects.islamic) studyText += buildFreeTextSection(card, 'study', 'islamic', t.islamic, grpObj, studentObj, 'en', map);

    if(studyText.trim()){
      report += '📖 ' + t.studyToday + ':\n' + studyText + '\n';
    }

    var homeText = '';
    if(currentSubjects.quran) homeText += buildQuranSection(card, 'homework', grpObj, studentObj, 'en', map);
    if(currentSubjects.arabic) homeText += buildFreeTextSection(card, 'homework', 'arabic', t.arabic, grpObj, studentObj, 'en', map);
    if(currentSubjects.islamic) homeText += buildFreeTextSection(card, 'homework', 'islamic', t.islamic, grpObj, studentObj, 'en', map);

    if(homeText.trim()){
      report += '📝 ' + t.homework + ':\n' + homeText + '\n';
    }

    var rawLevel = (card.querySelector('.student-level') || {}).value || 'ممتاز';
    report += '⭐ ' + t.level + ': ' + translateLevel(rawLevel, 'en') + '\n';
    if(notes){
      var tNotes = map[notes] || notes;
      report += '📌 ' + t.notes + ': ' + tNotes + '\n';
    }
    if(studentConstants.length){
      studentConstants.forEach(function(c){
        if(c.key && c.value){
          var tk = map[String(c.key).trim()] || c.key;
          var tv = map[String(c.value).trim()] || c.value;
          report += '🔸 ' + tk + ' : ' + tv + '\n';
        }
      });
    }
    report += '\n';
  });

  if(teacher.trim() !== ''){
    var tTeacher = map[teacher.trim()] || teacher;
    var teacherPrefix = teacherGender === 'female' ? '👩🏫 ' : '👨🏫 ';
    report += '━━━━━━━━━━━━━━━━━━━━━━━━━━\n';
    report += teacherPrefix + t.teacher + ': ' + tTeacher + '\n';
  }

  return { text: report, meta: res };
}

export async function generateReport(lang){
  lang = lang || 'ar';
  var out = document.getElementById('output');
  var so = document.getElementById('sheetOutput');
  if(lang !== 'en'){
    var text = generateReportText();
    if(out){ out.value = text; out.dir = 'rtl'; }
    if(so){ so.value = text; so.dir = 'rtl'; }
    showNotify('تم إنشاء التقرير');
    if(window.innerWidth < 1024 && typeof window.openReportSheet === 'function'){
      window.openReportSheet();
    }
    return;
  }

  var btnEn = document.getElementById('btnGenReportEn');
  if(btnEn) btnEn.disabled = true;
  showNotify('⏳ جاري إنشاء التقرير الإنجليزي...');
  try {
    var result = await generateReportTextAsync('en');
    var enText = result.text || '';
    var meta = result.meta || {};
    if(out){ out.value = enText; out.dir = 'ltr'; }
    if(so){ so.value = enText; so.dir = 'ltr'; }
    if(meta.missingKey){
      showNotify('تم إنشاء التقرير (أضف مفتاح Gemini في الإعدادات لترجمة الأسماء والملاحظات الحرة)');
    } else if(meta.offline){
      showNotify('تم إنشاء التقرير (بدون إنترنت — تم استخدام الترجمة المحلية)');
    } else if(meta.failed){
      showNotify('تم إنشاء التقرير (تعذرت الترجمة الأونلاين؛ تحقق من المفتاح)');
    } else {
      showNotify('✅ تم إنشاء التقرير الإنجليزي');
    }
    if(window.innerWidth < 1024 && typeof window.openReportSheet === 'function'){
      window.openReportSheet();
    }
  } finally {
    if(btnEn) btnEn.disabled = false;
  }
}

export function exportToWordFromState(state, report){
  var group = cleanGroupName(state.group || 'تقرير');
  var teacher = state.teacher || '';
  var date = state.date ? state.date.split('-').reverse().join('/') : '';
  var dur = '';
  var di = parseInt(state.duration);
  if(di>0){ var h=Math.floor(di/60), m=di%60; if(h) dur+=h+' س '; if(m) dur+=m+' د'; }
  var subs = state.subjects || (typeof window.subjectsFromString === 'function' ? window.subjectsFromString(state.subject) : { quran: true, arabic: false, islamic: false });
  var activeSubs = [];
  if (subs.quran) activeSubs.push('القرآن الكريم');
  if (subs.arabic) activeSubs.push('اللغة العربية');
  if (subs.islamic) activeSubs.push('العلوم الشرعية');
  var subj = activeSubs.join(' و ');
  var grpObj = data.groups.find(function(g){ return normalize(g.name) === normalize((state.group || '').trim()); });
  var attLabels = window.ATT_LABELS || { present:'حاضر', excused:'غائب بعذر', absent:'غائب بدون عذر' };
  var tGender = state.teacherGender || (data.settings && data.settings.teacherGender) || 'male';

  var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><style>body{font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right}table{border-collapse:collapse;width:100%}th,td{border:1px solid #333;padding:10px}th{background:#f2f2f2}</style></head><body><h2>تقرير الحصة</h2><p><b>الجروب:</b> '+escapeHtml(group)+'</p><p><b>التاريخ:</b> '+escapeHtml(date)+'</p><p><b>الحصة:</b> '+escapeHtml(state.lesson||'')+'</p><p><b>المدة:</b> '+escapeHtml(dur)+'</p><p><b>المادة:</b> '+escapeHtml(subj)+'</p><p><b>'+(tGender==='female'?'المعلمة:':'المعلم:')+'</b> '+escapeHtml(teacher)+'</p><table><thead><tr><th>الطالب</th><th>الحضور</th><th>دراسة اليوم</th><th>المطلوب</th><th>المستوى</th></tr></thead><tbody>';
  (state.students||[]).forEach(function(st){
    var sl = [], hl = [];
    var studentObj = grpObj ? data.students.find(function(x){ return x.groupId === grpObj.id && normalize(x.name) === normalize(st.name || ''); }) : null;
    var stGender = st.gender || (studentObj && studentObj.gender) || 'male';
    var stAttLabels = stGender === 'female' ? { present:'حاضرة', excused:'غائبة بعذر', absent:'غائبة بدون عذر' } : attLabels;
    function renderQuranRow(r, isStudy){
      var form = r.form || 'surah-ayat';
      var tmp = document.createElement('div');
      var renderRowFn = window.renderRow;
      if (typeof renderRowFn === 'function') {
        tmp.innerHTML = renderRowFn(isStudy?'study':'homework', r.type, form);
      }
      var row = tmp.firstElementChild;
      if (!row) return '';
      if(form === 'free-text'){ var fi = row.querySelector('.free-text-input'); if(fi) fi.value = r.text || ''; }
      else {
        row.querySelector('.main-surah').value = r.mainSurah || '';
        var rt = r.rangeType || 'ayat';
        var rSel = row.querySelector('.range-type-select');
        if(rSel) rSel.value = rt;
        if(rt === 'surahs'){
          var ar = row.querySelector('.ayat-range');
          var sr = row.querySelector('.surahs-range');
          if(ar) ar.style.display = 'none';
          if(sr) sr.style.display = 'flex';
          var ts = row.querySelector('.to-surah');
          if(ts) ts.value = r.toSurah || '';
        } else {
          var faEl = row.querySelector('.from-aya');
          var taEl = row.querySelector('.to-aya');
          if(faEl) faEl.value = r.from || '';
          if(taEl) taEl.value = r.to || '';
        }
      }
      var txt = getRowText(row);
      if(txt){
        txt = txt.replace('⏺ ','');
        getActiveSuffixes(isStudy?'study':'homework', r.type, grpObj, studentObj).forEach(function(sfx){ txt += ' ' + sfx.text; });
        return txt;
      }
      return '';
    }
    if(st.attendance === 'present'){
      if(subs.quran){
        (st.studyRows||[]).forEach(function(r){ var t = renderQuranRow(r, true); if(t) sl.push(t); });
        getActiveFullTexts('study','quran',grpObj,studentObj).forEach(function(f){ sl.push(f.text); });
        (st.homeworkRows||[]).forEach(function(r){ var t = renderQuranRow(r, false); if(t) hl.push(t); });
        getActiveFullTexts('homework','quran',grpObj,studentObj).forEach(function(f){ hl.push(f.text); });
      }
      if(subs.arabic){
        (st.arabicStudyRows||[]).forEach(function(txt){ if(txt) sl.push('عربية: ' + txt); });
        getActiveFullTexts('study','arabic',grpObj,studentObj).forEach(function(f){ sl.push('عربية: ' + f.text); });
        (st.arabicHomeworkRows||[]).forEach(function(txt){ if(txt) hl.push('عربية: ' + txt); });
        getActiveFullTexts('homework','arabic',grpObj,studentObj).forEach(function(f){ hl.push('عربية: ' + f.text); });
      }
      if(subs.islamic){
        (st.islamicStudyRows||[]).forEach(function(txt){ if(txt) sl.push('شرعية: ' + txt); });
        getActiveFullTexts('study','islamic',grpObj,studentObj).forEach(function(f){ sl.push('شرعية: ' + f.text); });
        (st.islamicHomeworkRows||[]).forEach(function(txt){ if(txt) hl.push('شرعية: ' + txt); });
        getActiveFullTexts('homework','islamic',grpObj,studentObj).forEach(function(f){ hl.push('شرعية: ' + f.text); });
      }
    }
    var levelDisplay = st.level || '—';
    if(st.notes && st.notes.trim()) levelDisplay += '<br><small><i>ملاحظات: ' + escapeHtml(st.notes.trim()) + '</i></small>';
    html += '<tr><td><b>'+escapeHtml(st.name||'—')+'</b></td><td>'+stAttLabels[st.attendance||'present']+'</td><td>'+(sl.join('<br>')||'—')+'</td><td>'+(hl.join('<br>')||'—')+'</td><td>'+levelDisplay+'</td></tr>';
  });
  html += '</tbody></table></body></html>';
  var blob = new Blob(['\ufeff', html], {type:'application/msword'});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = group+'_تقرير_'+date.replace(/\//g,'-')+'.doc';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  showNotify('تم تصدير Word');
}

export function exportToWord(){
  if (typeof window.collectFormState === 'function') {
    var state = window.collectFormState();
    var out = document.getElementById('output');
    exportToWordFromState(state, out ? out.value : '');
  }
}

export function parseEditedReportForStudent(report, studentName){
  var marker = '--- ' + studentName + ' ---';
  var idx = report.indexOf(marker);
  if(idx === -1) return null;
  var start = idx + marker.length;
  var nx = report.indexOf('--- ', start);
  var end = nx === -1 ? report.length : nx;
  var section = report.substring(start, end);
  var m = section.match(/قمنا بدراسة مايلي\s*:([\s\S]*?)(?=المطلوب\s*:|$)/);
  if(!m) return null;
  var items = []; var cur = 'quran';
  m[1].split('\n').forEach(function(line){
    line = line.trim(); if(!line) return;
    if(line.indexOf('القرآن') !== -1){ cur = 'quran'; return; }
    if(line.indexOf('العربية') !== -1){ cur = 'arabic'; return; }
    if(line.indexOf('الشرعية') !== -1){ cur = 'islamic'; return; }
    if(line.indexOf('⏺') === 0){
      var t = line.replace(/^⏺\s*/, '').trim();
      if(t) items.push({ subject: cur, type: 'دراسة', text: t });
    }
  });
  return { studyItems: items };
}

function _ensure24HourHHMM(timeStr){
  if (!timeStr) return '';
  var parts = String(timeStr).trim().split(':');
  if (parts.length < 2) return String(timeStr).trim();
  var h = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return String(timeStr).trim();
  return String(((h % 24) + 24) % 24).padStart(2, '0') + ':' + String(((m % 60) + 60) % 60).padStart(2, '0');
}

export function getMonthlyScheduleLines(groupId, year, month, lang){
  var isEn = lang === 'en';
  var groupObj = (data && Array.isArray(data.groups))
    ? data.groups.find(function(g){ return g.id === groupId; })
    : null;
  if (!groupObj) return [];

  var teacherTZ = getTeacherTimezone();
  var targetTZ = (groupObj.timezone && String(groupObj.timezone).trim()) ? String(groupObj.timezone).trim() : teacherTZ;
  var padMonth = String(month).padStart(2, '0');
  var refDateISO = year + '-' + padMonth + '-15';
  var monthStartISO = year + '-' + padMonth + '-01';
  var lastDay = new Date(year, month, 0).getDate();
  var monthEndISO = year + '-' + padMonth + '-' + String(lastDay).padStart(2, '0');

  var dayNames = isEn
    ? REPORT_I18N.en.days
    : ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  var lines = [];
  function addUniqueLine(line){
    if (line && lines.indexOf(line) === -1) lines.push(line);
  }
  function formatSlot(dayLabel, time24){
    if (!time24) return '';
    return isEn
      ? (dayLabel + ' ' + time24 + ' (their local time)')
      : (dayLabel + ' ' + time24 + ' بتوقيتهم');
  }

  var rules = Array.isArray(groupObj.schedule) ? groupObj.schedule : [];
  rules.forEach(function(r){
    if (!r || !r.time) return;
    var rStart = r.startDate || r.createdAt || '';
    if (rStart && rStart > monthEndISO) return;
    if (r.endDate && r.endDate < monthStartISO) return;

    var convertedTime = _ensure24HourHHMM(convertTimeBetweenTimezones(refDateISO, r.time, teacherTZ, targetTZ));
    var rep = r.repeat || 'weekly';

    if (rep === 'daily') {
      addUniqueLine(formatSlot(isEn ? 'Daily' : 'يومياً', convertedTime));
      return;
    }
    if (rep === 'monthly') {
      var dom = parseInt(r.monthlyDay, 10) || (r.startDate ? new Date(r.startDate + 'T00:00:00').getDate() : 1);
      var clampedDom = Math.min(Math.max(1, dom), lastDay);
      var dow = new Date(year, month - 1, clampedDom).getDay();
      if (dayNames[dow]) addUniqueLine(formatSlot(dayNames[dow], convertedTime));
      return;
    }

    var days = (Array.isArray(r.daysOfWeek) && r.daysOfWeek.length)
      ? r.daysOfWeek
      : (typeof r.dayOfWeek === 'number' ? [r.dayOfWeek] : []);
    days.forEach(function(d){
      if (dayNames[d]) addUniqueLine(formatSlot(dayNames[d], convertedTime));
    });
  });

  if (!lines.length && Array.isArray(data && data.appointments)) {
    data.appointments.forEach(function(a){
      if (!a || a.groupId !== groupId || a.type !== 'extra' || !a.date || !a.time) return;
      var ay = parseInt(a.date.slice(0, 4), 10);
      var am = parseInt(a.date.slice(5, 7), 10);
      if (ay !== year || am !== month) return;
      var dow = new Date(a.date + 'T00:00:00').getDay();
      var convertedTime = _ensure24HourHHMM(convertTimeBetweenTimezones(a.date, a.time, teacherTZ, targetTZ));
      if (dayNames[dow]) addUniqueLine(formatSlot(dayNames[dow], convertedTime));
    });
  }

  return lines;
}

function _detectMonthlySubjects(targetSessions, lang){
  var isEn = lang === 'en';
  var subs = { quran: false, arabic: false, islamic: false };
  var customLabels = [];

  function addCustom(lbl){
    var clean = String(lbl || '').trim();
    if (!clean) return;
    if (normalize(clean) === 'القرآن الكريم' || normalize(clean) === 'قرآن' || clean.toLowerCase() === 'holy quran' || clean.toLowerCase() === 'quran') {
      subs.quran = true;
      return;
    }
    if (normalize(clean) === 'اللغة العربية' || normalize(clean) === 'عربية' || clean.toLowerCase() === 'arabic language' || clean.toLowerCase() === 'arabic') {
      subs.arabic = true;
      return;
    }
    if (normalize(clean) === 'العلوم الشرعية' || normalize(clean) === 'شرعية' || clean.toLowerCase() === 'islamic studies' || clean.toLowerCase() === 'islamic') {
      subs.islamic = true;
      return;
    }
    if (customLabels.indexOf(clean) === -1) customLabels.push(clean);
  }

  (targetSessions || []).forEach(function(s){
    if (s && s.subjects && typeof s.subjects === 'object') {
      if (s.subjects.quran) subs.quran = true;
      if (s.subjects.arabic) subs.arabic = true;
      if (s.subjects.islamic) subs.islamic = true;
    }
    if (s && s.subject) {
      String(s.subject).split(/\s*(?:\+|&|،|,|\sو\s)\s*/).forEach(function(part){
        if (part && part.trim()) addCustom(part.trim());
      });
    }
    var sdStudents = (s && s.data && Array.isArray(s.data.students)) ? s.data.students : [];
    sdStudents.forEach(function(st){
      if (st.studyRows && st.studyRows.length) subs.quran = true;
      if (st.arabicStudyRows && st.arabicStudyRows.length) subs.arabic = true;
      if (st.islamicStudyRows && st.islamicStudyRows.length) subs.islamic = true;
    });
  });

  if (!subs.quran && !subs.arabic && !subs.islamic && !customLabels.length) {
    subs.quran = true;
  }

  var labels = [];
  if (isEn) {
    if (subs.quran) labels.push(REPORT_I18N.en.quran);
    if (subs.arabic) labels.push(REPORT_I18N.en.arabic);
    if (subs.islamic) labels.push(REPORT_I18N.en.islamic);
  } else {
    if (subs.quran) labels.push('القرآن الكريم');
    if (subs.arabic) labels.push('اللغة العربية');
    if (subs.islamic) labels.push('العلوم الشرعية');
  }
  customLabels.forEach(function(cl){
    if (labels.indexOf(cl) === -1) labels.push(cl);
  });

  return {
    flags: subs,
    labelsList: labels,
    subjectsLine: labels.join(' + ')
  };
}

function _resolveMonthlyOwnerContext(ownerType, ownerId, targetSessions){
  var groupName = '';
  var gidC = null;
  var targetStudents = [];

  if (ownerType === 'group') {
    var g = data.groups.find(function(x){ return x.id === ownerId; });
    groupName = g ? g.name : '';
    gidC = ownerId;
    targetStudents = data.students.filter(function(s){
      return s.groupId === ownerId && targetSessions.some(function(ts){ return (ts.studentIds || []).indexOf(s.id) !== -1; });
    });
    if (!targetStudents.length) {
      var seenNames = {};
      targetSessions.forEach(function(ts){
        var sdSt = (ts.data && Array.isArray(ts.data.students)) ? ts.data.students : [];
        sdSt.forEach(function(stRow){
          var nm = normalize(stRow.name || '');
          if (nm && !seenNames[nm]) {
            seenNames[nm] = true;
            targetStudents.push({ id: '', name: stRow.name.trim(), gender: stRow.gender || 'male', constants: [] });
          }
        });
      });
    }
  } else {
    var stSingle = data.students.find(function(x){ return x.id === ownerId; });
    var gSingle = stSingle ? data.groups.find(function(x){ return x.id === stSingle.groupId; }) : null;
    groupName = gSingle ? gSingle.name : '';
    gidC = gSingle ? gSingle.id : null;
    if (stSingle) targetStudents = [stSingle];
  }

  var getConstantFn = (typeof window !== 'undefined' && window.getConstant)
    ? window.getConstant
    : function(type, id, key, fallback){
        var list = type === 'group' ? (data.groups || []) : (data.students || []);
        var owner = list.find(function(o){ return o.id === id; });
        if (!owner || !owner.constants) return fallback || '';
        for (var i = 0; i < owner.constants.length; i++) {
          if (normalize(owner.constants[i].key) === normalize(key)) return owner.constants[i].value;
        }
        return fallback || '';
      };

  var refs = gidC ? String(getConstantFn('group', gidC, 'المراجع', '') || '').trim() : '';
  var familyConst = gidC ? String(getConstantFn('group', gidC, 'مواعيد الأسرة', '') || '').trim() : '';
  if (familyConst === '[أضف المواعيد هنا]') familyConst = '';

  return {
    groupName: groupName,
    gidC: gidC,
    targetStudents: targetStudents,
    refs: refs,
    familyConst: familyConst
  };
}

function _assembleMonthlyReportTemplate(opts){
  var isEn = opts.lang === 'en';
  var headerStudents = (opts.studentNames && opts.studentNames.length)
    ? opts.studentNames.join(isEn ? ' & ' : ' و ')
    : (isEn ? '—' : '—');
  var refsText = (opts.refs && String(opts.refs).trim()) ? String(opts.refs).trim() : '  ';
  var schedText = (opts.scheduleLines && opts.scheduleLines.length)
    ? opts.scheduleLines.join('\n')
    : ((opts.familyConst && opts.familyConst.trim()) ? opts.familyConst.trim() : (isEn ? '[Add schedule here]' : '[أضف المواعيد هنا]'));

  var draft = '';
  if (isEn) {
    draft += '📋 Monthly Report\n\n';
    draft += '🔹 Group Name: [ ' + opts.groupName + ' ]\n';
    draft += '🔹 Student Name: [ ' + headerStudents + ' ]\n';
    draft += '🔹 Subject: [ ' + opts.subjectsLine + ' ]\n';
    draft += '🔹 Total Hours During the Month: [ ' + opts.durationText + ' ]\n';
    draft += '🔹 References: [ ' + refsText + ' ]\n\n';
    draft += '📖 Studied During the Month :\n\n';
  } else {
    draft += '📋 التقرير الشهري\n\n';
    draft += '🔹 اسم الجروب: [ ' + opts.groupName + ' ]\n';
    draft += '🔹 اسم الطالب: [ ' + headerStudents + ' ]\n';
    draft += '🔹 المادة: [ ' + opts.subjectsLine + ' ]\n';
    draft += '🔹 عدد الساعات خلال الشهر: [ ' + opts.durationText + ' ]\n';
    draft += '🔹 المراجع: [ ' + refsText + ' ]\n\n';
    draft += '📖 ما تم دراسته خلال الشهر :\n\n';
  }

  (opts.students || []).forEach(function(st){
    draft += st.name + ' :\n';
    var items = Array.isArray(st.items) ? st.items : [];
    if (items.length) {
      items.forEach(function(it){
        var cleanSummary = String(it.summary || '').replace(/^\{+|\}+$/g, '').trim();
        if (cleanSummary) {
          draft += '🪻' + it.subject + ': {' + cleanSummary + '}\n';
        }
      });
    } else {
      draft += isEn
        ? '🪻' + REPORT_I18N.en.quran + ': {Scheduled lessons completed}\n'
        : '🪻القرآن الكريم: {تمت دراسة الحصص المقررة}\n';
    }
    draft += '\n';
  });

  draft += isEn ? '🔔Family Schedule During the Month🔔\n' : '🔔مواعيد الأسرة خلال الشهر🔔\n';
  draft += schedText;
  return draft;
}

function _collectRawStudentSessionsPayload(st, targetSessions, totalStudentsCount){
  var sSessions = st.id
    ? targetSessions.filter(function(s){ return (s.studentIds || []).indexOf(st.id) !== -1; })
    : targetSessions;

  return sSessions.map(function(s){
    var sd = s.data;
    var sData = null;
    if (sd && Array.isArray(sd.students)) {
      sData = sd.students.find(function(x){ return normalize(x.name) === normalize(st.name); });
      if (!sData && sd.students.length === 1 && totalStudentsCount === 1) {
        sData = sd.students[0];
      }
    }
    var studyRows = (sData && Array.isArray(sData.studyRows)) ? sData.studyRows.map(function(r){
      if (!r) return null;
      if (r.form === 'free-text') return { type: r.type || '', form: 'free-text', text: r.text || '' };
      if (!r.mainSurah) return null;
      return {
        type: r.type || '',
        rangeType: r.rangeType || 'ayat',
        mainSurah: r.mainSurah,
        from: r.from || '',
        to: r.to || '',
        toSurah: r.toSurah || ''
      };
    }).filter(Boolean) : [];

    var arabicStudyRows = (sData && Array.isArray(sData.arabicStudyRows)) ? sData.arabicStudyRows.filter(Boolean) : [];
    var islamicStudyRows = (sData && Array.isArray(sData.islamicStudyRows)) ? sData.islamicStudyRows.filter(Boolean) : [];
    var hasRows = studyRows.length || arabicStudyRows.length || islamicStudyRows.length;

    var entry = {
      date: s.date || '',
      lessonNumber: s.lessonNumber || (sd && sd.lesson) || '',
      attendance: (sData && sData.attendance) ? sData.attendance : 'present',
      subject: s.subject || '',
      subjects: s.subjects || null,
      studyRows: studyRows,
      arabicStudyRows: arabicStudyRows,
      islamicStudyRows: islamicStudyRows
    };
    if ((s.reportEdited && s.report) || (!hasRows && s.report)) {
      entry.report = String(s.report);
    }
    return entry;
  });
}

function _buildMonthlyGeminiPrompt(groupName, studentsData, lang){
  var isEn = lang === 'en';
  var schema = '{ "subjectsLine": "...", "students": [{ "name": "...", "items": [{ "subject": "...", "summary": "..." }] }] }';

  if (isEn) {
    return [
      'You are summarizing raw monthly Quran, Arabic, Islamic Studies, and any other tutoring sessions into concise structured JSON.',
      'Return ONLY valid JSON strictly matching this schema (no markdown, no extra keys):',
      schema,
      '',
      'Strict Content & Phrasing Rules:',
      '1) Language: Write "subjectsLine", student "name" (clean English transliteration), "subject" names, and "summary" strings in clean, concise English.',
      '2) Detect ALL subjects actually present across the sessions, including custom subjects mentioned in text/reports (e.g. if sessions mention English Language / اللغة الإنجليزية, include "English Language" in subjectsLine and emit an item for it). Join all detected subjects in "subjectsLine" with " + " (e.g. "Holy Quran + Arabic Language").',
      '3) NO AI essays, NO storytelling, NO greetings, NO notes, NO teacher advice.',
      '4) Holy Quran summary phrasing: Combine memorization/recitation progression into ONE range (e.g. "Completed memorization of Surah Al-Qalam and Surah Al-Mulk up to Ayah 13" or "Memorized up to Surah Al-Masad Ayah 4"). Combine revision into ONE range (e.g. "Revised from Surah An-Nazi\'at to Surah Al-Muzzammil" or "Revised previously memorized Surahs"). ONLY include standalone Maqra\'ah / extra reading unrelated to preparing new memorization (e.g. "Read Surah Al-Hajj from Ayah 16 to end and Surah Al-Mu\'minun to Ayah 74") — IGNORE preparatory reading for new memorization. Separate parts with " - ".',
      '5) Arabic & Other Subjects: Summarize concisely into one compact phrase (e.g. "Studied Levels 2 & 3 reading words with Fathah" or "Studied Arabic letters up to Dhad with Fathah").',
      '',
      'Group: ' + groupName,
      'Raw Monthly Sessions JSON:',
      JSON.stringify(studentsData)
    ].join('\n');
  }

  return [
    'أنت تلخص حصص الشهر للقرآن الكريم واللغة العربية والعلوم الشرعية وأي مواد أخرى في كائن JSON موجز ودقيق.',
    'أرجع كائن JSON صالحاً فقط يطابق هذا الهيكل حرفياً دون أي نص إضافي:',
    schema,
    '',
    'القواعد الصارمة للصياغة والمحتوى:',
    '1) اكتشف جميع المواد الموجودة فعلياً في الحصص حتى لو كانت مواد مخصصة غير قياسية (مثلاً: إذا ذُكرت اللغة الإنجليزية في الحصص، أدرج "لغة إنجليزية" أو "اللغة الإنجليزية" في subjectsLine وأنشئ لها عنصراً في items). افصل بين المواد في subjectsLine بـ " + " (مثل: "القرآن الكريم + اللغة العربية").',
    '2) ممنوع الإنشائيات أو السرد القصصي أو المقدمات أو النصائح أو الملاحظات.',
    '3) صياغة القرآن الكريم بأسلوب موجز مطابق تماماً لهذه الأمثلة:',
    '   - ادمج تقدم الحفظ أو التسميع الجديد في نطاق واحد متصل (مثل: "إتمام حفظ سورة القلم وسورة الملك حتى الآية 13" أو "تم حفظ حتى سورة المسد الآية 4").',
    '   - ادمج المراجعة في نطاق واحد متصل (مثل: "ومراجعة من سورة النازعات حتى سورة المزمل" أو "ومراجعة على ما سبق حفظه").',
    '   - أدرج القراءة فقط إذا كانت مقرأة مستقلة أو قراءة إضافية (مثل "استكمال المقرأة") بصيغة مثل: "قراءة سورة الحج من الآية 16 إلى آخر السورة وسورة المؤمنون إلى الآية 74" — وتجاهل تماماً القراءة التمهيدية للحفظ الجديد.',
    '   - افصل بين أجزاء ملخص القرآن بـ " - ".',
    '4) صياغة اللغة العربية والمواد الأخرى في جملة واحدة مركزة (مثل: "دراسة المستوى الثاني والثالث في قراءة الكلمات بحركة الفتح" أو "دراسة الحروف العربية حتى حرف (ض) بحركة الفتح").',
    '',
    'المجموعة: ' + groupName,
    'بيانات الحصص الخام (JSON):',
    JSON.stringify(studentsData)
  ].join('\n');
}

export function generateMonthlyDraft(ownerType, ownerId, year, month){
  var targetSessions = (data.sessions || []).filter(function(s){
    if(!s || !s.date) return false;
    var y = parseInt(s.date.slice(0,4), 10); var m = parseInt(s.date.slice(5,7), 10);
    return y === year && m === month && (ownerType === 'group' ? s.groupId === ownerId : (s.studentIds||[]).indexOf(ownerId) !== -1);
  });
  targetSessions.sort(function(a,b){ return a.date.localeCompare(b.date); });
  if(targetSessions.length === 0) return 'لا توجد حصص مسجلة في هذا الشهر.';

  var totalMins = targetSessions.reduce(function(sum, s){ return sum + (parseInt(s.duration, 10) || 0); }, 0);
  var durText = durationToWords(totalMins);
  var ctx = _resolveMonthlyOwnerContext(ownerType, ownerId, targetSessions);
  var subjSummary = _detectMonthlySubjects(targetSessions, 'ar');
  var scheduleLines = ctx.gidC ? getMonthlyScheduleLines(ctx.gidC, year, month, 'ar') : [];

  var studentBlocks = ctx.targetStudents.map(function(st){
    var sSessions = st.id
      ? targetSessions.filter(function(s){ return (s.studentIds||[]).indexOf(st.id) !== -1; })
      : targetSessions;

    var memRows = [], revRows = [], maqraaRows = [], otherQuranRows = [];
    var ai = [], ii = [];

    sSessions.forEach(function(s){
      if(s.reportEdited && s.report){
        var p = parseEditedReportForStudent(s.report, st.name);
        if(p && p.studyItems.length){
          p.studyItems.forEach(function(it){
            if(it.subject === 'quran') otherQuranRows.push(it.text);
            else if(it.subject === 'arabic') ai.push(it.text);
            else ii.push(it.text);
          });
          return;
        }
      }
      var sd = s.data;
      if(sd && sd.students){
        var sData = sd.students.find(function(x){ return normalize(x.name) === normalize(st.name); });
        if(!sData && sd.students.length === 1 && ctx.targetStudents.length === 1) sData = sd.students[0];
        if(sData && sData.attendance === 'present'){
          if(sData.studyRows) sData.studyRows.forEach(function(row){
            var rowType = String(row.type || '').trim();
            var txt = '';
            if(row.form === 'free-text'){
              txt = (row.text || '').trim();
            } else if(row.mainSurah){
              if(row.rangeType === 'surahs'){
                txt = 'من سورة ' + row.mainSurah + (row.toSurah ? (' إلى سورة ' + row.toSurah) : '');
              } else {
                txt = 'سورة ' + row.mainSurah;
                if(row.from && row.to) txt += ' من الآية ' + row.from + ' حتى ' + row.to;
                else if(row.to) txt += ' حتى الآية ' + row.to;
              }
            }
            if(!txt) return;
            if(rowType.indexOf('مراجعة') !== -1){
              if(revRows.indexOf(txt) === -1) revRows.push(txt);
            } else if(rowType.indexOf('قراءة') !== -1){
              if(rowType.indexOf('مقرأة') !== -1 || txt.indexOf('مقرأة') !== -1){
                if(maqraaRows.indexOf(txt) === -1) maqraaRows.push(txt);
              }
            } else if(rowType.indexOf('حفظ') !== -1 || rowType.indexOf('تسميع') !== -1){
              if(memRows.indexOf(txt) === -1) memRows.push(txt);
            } else {
              if(otherQuranRows.indexOf(txt) === -1) otherQuranRows.push(txt);
            }
          });
          if(sData.arabicStudyRows) sData.arabicStudyRows.forEach(function(t){ if(t && ai.indexOf(t) === -1) ai.push(t); });
          if(sData.islamicStudyRows) sData.islamicStudyRows.forEach(function(t){ if(t && ii.indexOf(t) === -1) ii.push(t); });
        }
      }
    });

    var qParts = [];
    if(memRows.length) qParts.push('حفظ ' + memRows.join('، '));
    if(revRows.length) qParts.push('ومراجعة ' + revRows.join('، '));
    if(maqraaRows.length) qParts.push('قراءة ' + maqraaRows.join('، '));
    if(otherQuranRows.length) qParts.push(otherQuranRows.join('، '));

    var items = [];
    if(qParts.length) items.push({ subject: 'القرآن الكريم', summary: qParts.join(' - ') });
    if(ai.length) items.push({ subject: 'اللغة العربية', summary: ai.join('، ') });
    if(ii.length) items.push({ subject: 'العلوم الشرعية', summary: ii.join('، ') });

    return { name: st.name, items: items };
  });

  return _assembleMonthlyReportTemplate({
    lang: 'ar',
    groupName: ctx.groupName,
    studentNames: ctx.targetStudents.map(function(s){ return s.name; }),
    subjectsLine: subjSummary.subjectsLine,
    durationText: durText,
    refs: ctx.refs,
    students: studentBlocks,
    scheduleLines: scheduleLines,
    familyConst: ctx.familyConst
  });
}

async function _generateLocalEnglishMonthlyDraft(ownerType, ownerId, year, month, targetSessions, allowOnlineTranslate){
  var t = REPORT_I18N.en;
  var totalMins = targetSessions.reduce(function(sum, s){ return sum + (parseInt(s.duration, 10) || 0); }, 0);
  var durText = translateDuration(totalMins, 'en');
  var ctx = _resolveMonthlyOwnerContext(ownerType, ownerId, targetSessions);
  var subjSummary = _detectMonthlySubjects(targetSessions, 'en');
  var scheduleLines = ctx.gidC ? getMonthlyScheduleLines(ctx.gidC, year, month, 'en') : [];

  var stringsToTranslate = [];
  if(ctx.refs) stringsToTranslate.push(ctx.refs);
  if(ctx.familyConst) stringsToTranslate.push(ctx.familyConst);

  var rawStudentBlocks = ctx.targetStudents.map(function(st){
    if(st.name) stringsToTranslate.push(st.name);
    var sSessions = st.id
      ? targetSessions.filter(function(s){ return (s.studentIds||[]).indexOf(st.id) !== -1; })
      : targetSessions;
    var memRows = [], revRows = [], maqraaRows = [], otherQuranRows = [];
    var ai = [], ii = [];

    sSessions.forEach(function(s){
      if(s.reportEdited && s.report){
        var p = parseEditedReportForStudent(s.report, st.name);
        if(p && p.studyItems.length){
          p.studyItems.forEach(function(it){
            if(it.text) stringsToTranslate.push(it.text);
            if(it.subject === 'quran') otherQuranRows.push({ rawText: it.text });
            else if(it.subject === 'arabic') ai.push(it.text);
            else ii.push(it.text);
          });
          return;
        }
      }
      var sd = s.data;
      if(sd && sd.students){
        var sData = sd.students.find(function(x){ return normalize(x.name) === normalize(st.name); });
        if(!sData && sd.students.length === 1 && ctx.targetStudents.length === 1) sData = sd.students[0];
        if(sData && sData.attendance === 'present'){
          if(sData.studyRows) sData.studyRows.forEach(function(row){
            var rowType = String(row.type || '').trim();
            var itemObj = null;
            if(row.form === 'free-text'){
              if(row.text && row.text.trim()){
                stringsToTranslate.push(row.text.trim());
                itemObj = { rawText: row.text.trim() };
              }
            } else if(row.mainSurah){
              var mSurah = translateSurahName(row.mainSurah, 'en');
              var rt;
              if(row.rangeType === 'surahs'){
                rt = 'from Surah ' + mSurah + (row.toSurah ? (' to Surah ' + translateSurahName(row.toSurah, 'en')) : '');
              } else {
                rt = 'Surah ' + mSurah;
                if(row.from && row.to) rt += ' Ayah ' + row.from + ' to ' + row.to;
                else if(row.to) rt += ' up to Ayah ' + row.to;
              }
              itemObj = { enText: rt };
            }
            if(!itemObj) return;
            if(rowType.indexOf('مراجعة') !== -1) revRows.push(itemObj);
            else if(rowType.indexOf('قراءة') !== -1){
              if(rowType.indexOf('مقرأة') !== -1 || (itemObj.rawText && itemObj.rawText.indexOf('مقرأة') !== -1)){
                maqraaRows.push(itemObj);
              }
            } else if(rowType.indexOf('حفظ') !== -1 || rowType.indexOf('تسميع') !== -1) memRows.push(itemObj);
            else otherQuranRows.push(itemObj);
          });
          if(sData.arabicStudyRows) sData.arabicStudyRows.forEach(function(txt){ if(txt){ stringsToTranslate.push(txt); ai.push(txt); } });
          if(sData.islamicStudyRows) sData.islamicStudyRows.forEach(function(txt){ if(txt){ stringsToTranslate.push(txt); ii.push(txt); } });
        }
      }
    });

    return { st: st, memRows: memRows, revRows: revRows, maqraaRows: maqraaRows, otherQuranRows: otherQuranRows, ai: ai, ii: ii };
  });

  var map = {};
  if (allowOnlineTranslate) {
    var res = await translateTextsOnline(stringsToTranslate, 'en');
    map = (res && res.map) || {};
  }

  function resolveItemsText(arr){
    var out = [];
    arr.forEach(function(it){
      var v = it.enText ? it.enText : (map[it.rawText] || it.rawText);
      if (v && out.indexOf(v) === -1) out.push(v);
    });
    return out;
  }

  var studentBlocks = rawStudentBlocks.map(function(blk){
    var stEn = map[blk.st.name.trim()] || blk.st.name;
    var qParts = [];
    var mList = resolveItemsText(blk.memRows);
    var rList = resolveItemsText(blk.revRows);
    var qList = resolveItemsText(blk.maqraaRows);
    var oList = resolveItemsText(blk.otherQuranRows);
    if(mList.length) qParts.push('Memorized ' + mList.join(', '));
    if(rList.length) qParts.push('Revised ' + rList.join(', '));
    if(qList.length) qParts.push('Read ' + qList.join(', '));
    if(oList.length) qParts.push(oList.join(', '));

    var aList = [];
    blk.ai.forEach(function(x){ var tx = map[String(x).trim()] || x; if(aList.indexOf(tx) === -1) aList.push(tx); });
    var iList = [];
    blk.ii.forEach(function(x){ var tx = map[String(x).trim()] || x; if(iList.indexOf(tx) === -1) iList.push(tx); });

    var items = [];
    if(qParts.length) items.push({ subject: t.quran, summary: qParts.join(' - ') });
    if(aList.length) items.push({ subject: t.arabic, summary: aList.join(', ') });
    if(iList.length) items.push({ subject: t.islamic, summary: iList.join(', ') });

    return { name: stEn, items: items };
  });

  return _assembleMonthlyReportTemplate({
    lang: 'en',
    groupName: ctx.groupName,
    studentNames: studentBlocks.map(function(b){ return b.name; }),
    subjectsLine: subjSummary.subjectsLine,
    durationText: durText,
    refs: ctx.refs ? (map[ctx.refs] || ctx.refs) : '',
    students: studentBlocks,
    scheduleLines: scheduleLines,
    familyConst: ctx.familyConst ? (map[ctx.familyConst] || ctx.familyConst) : ''
  });
}

export async function generateMonthlyDraftAsync(ownerType, ownerId, year, month, lang){
  var targetLang = (lang === 'en') ? 'en' : 'ar';
  var sessions = Array.isArray(data && data.sessions) ? data.sessions : [];
  var targetSessions = sessions.filter(function(s){
    if(!s || !s.date) return false;
    var y = parseInt(s.date.slice(0,4), 10);
    var m = parseInt(s.date.slice(5,7), 10);
    return y === year && m === month && (ownerType === 'group' ? s.groupId === ownerId : (s.studentIds||[]).indexOf(ownerId) !== -1);
  });
  targetSessions.sort(function(a,b){ return a.date.localeCompare(b.date); });
  if(targetSessions.length === 0){
    return targetLang === 'en' ? 'No sessions recorded for this month.' : 'لا توجد حصص مسجلة في هذا الشهر.';
  }

  var apiKey = (data && data.settings && data.settings.geminiApiKey ? String(data.settings.geminiApiKey) : '').trim();
  var isOnline = (typeof navigator === 'undefined') ? true : (navigator.onLine !== false);
  var aiAttemptedAndFailed = false;

  if (apiKey && isOnline) {
    try {
      var totalMins = targetSessions.reduce(function(sum, s){ return sum + (parseInt(s.duration, 10) || 0); }, 0);
      var durText = targetLang === 'en' ? translateDuration(totalMins, 'en') : durationToWords(totalMins);
      var ctx = _resolveMonthlyOwnerContext(ownerType, ownerId, targetSessions);
      var scheduleLines = ctx.gidC ? getMonthlyScheduleLines(ctx.gidC, year, month, targetLang) : [];

      var rawStudentsPayload = ctx.targetStudents.map(function(st){
        return {
          name: st.name,
          sessions: _collectRawStudentSessionsPayload(st, targetSessions, ctx.targetStudents.length)
        };
      });

      var prompt = _buildMonthlyGeminiPrompt(ctx.groupName, rawStudentsPayload, targetLang);
      var parsed = await callGeminiGenerateJson(apiKey, prompt);

      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.students) && parsed.students.length > 0 && typeof parsed.subjectsLine === 'string' && parsed.subjectsLine.trim()) {
        var studentBlocks = parsed.students.map(function(st){
          var items = Array.isArray(st.items)
            ? st.items.filter(function(it){ return it && it.subject && it.summary; }).map(function(it){
                return {
                  subject: String(it.subject).trim(),
                  summary: String(it.summary).replace(/^\{+|\}+$/g, '').trim()
                };
              })
            : [];
          return {
            name: String(st.name || '').trim() || '—',
            items: items
          };
        });

        var headerStudentNames = studentBlocks.map(function(b){ return b.name; }).filter(Boolean);
        return _assembleMonthlyReportTemplate({
          lang: targetLang,
          groupName: ctx.groupName,
          studentNames: headerStudentNames.length ? headerStudentNames : ctx.targetStudents.map(function(s){ return s.name; }),
          subjectsLine: parsed.subjectsLine.trim(),
          durationText: durText,
          refs: ctx.refs,
          students: studentBlocks,
          scheduleLines: scheduleLines,
          familyConst: ctx.familyConst
        });
      }
      aiAttemptedAndFailed = true;
    } catch (err) {
      aiAttemptedAndFailed = true;
      console.warn('AI monthly report generation failed, falling back to local draft:', err);
    }
  }

  if (targetLang === 'en') {
    return _generateLocalEnglishMonthlyDraft(ownerType, ownerId, year, month, targetSessions, !aiAttemptedAndFailed);
  }
  return generateMonthlyDraft(ownerType, ownerId, year, month);
}

if (typeof window !== 'undefined') {
  Object.assign(window, {
    buildQuranSection,
    buildFreeTextSection,
    generateReportText,
    generateReportTextAsync,
    generateReport,
    getRowText,
    durationToWords,
    cleanGroupName,
    getSubjectLabel,
    getActiveSuffixes,
    getActiveFullTexts,
    parseEditedReportForStudent,
    getMonthlyScheduleLines,
    generateMonthlyDraft,
    generateMonthlyDraftAsync,
    exportToWordFromState,
    exportToWord
  });
}
