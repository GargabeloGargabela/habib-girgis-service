// Arabic labels for the enumerations stored in the database.

export const KIND = { member: 'مخدوم', servant: 'خادم' };
export const STATUS = { active: 'نشط', irregular: 'متقطّع', lapsed: 'منقطع', moved: 'انتقل لخدمة أخرى' };
export const ROLE = { admin: 'إدارة', servant: 'خادم' };

export const MEETING_TYPES = { regular: 'اجتماع', servants: 'اجتماع خدام', trip: 'رحلة', other: 'نشاط آخر' };
// Whether a meeting type normally counts towards "frequent absence" (editable per meeting).
export const MEETING_COUNTS_DEFAULT = { regular: true, servants: true, trip: false, other: false };
export const AUDIENCE = { all: 'الجميع', servants: 'الخدام فقط' };
export const MEETING_STATUS = { open: 'مفتوح', closed: 'منتهي', cancelled: 'ملغي' };

export const FU_TYPES = { call: 'اتصال', visit: 'زيارة', message: 'رسالة', meeting: 'لقاء', other: 'أخرى' };
export const FU_OUTCOMES = { reached: 'تم التواصل', no_answer: 'لم يرد', needs_action: 'يحتاج تدخل' };

export const REASONS = {
  frequent: 'غياب متكرر',
  missedLast: 'غاب عن آخر لقاء',
  due: 'متابعة مستحقة',
  needsAction: 'يحتاج تدخل',
};

export const DEFAULT_SETTINGS = {
  absenceThreshold: 3, // consecutive unexplained misses before "frequent absence"
  meetingWeekday: 5, // Friday (0 = Sunday)
};

// ---- finance (administration only) ----
export const LEDGER_TYPES = { payment: 'شهرية', donation: 'تبرع', expense: 'مصروف' };
export const EXPENSE_CATEGORIES = { gifts: 'هدايا', drinks: 'مشروبات', food: 'مأكولات', bookings: 'حجوزات', other: 'أخرى' };
export const DONOR_TYPES = { servant: 'خادم', priest: 'أبونا', other: 'آخر' };
// Status of one servant's subscription for one month.
export const PAY_STATUS = { paid: 'مسدّد', partial: 'جزئي', unpaid: 'لم يدفع', exempt: 'معفى', over: 'دفع زيادة', extra: 'دفعة إضافية' };
export const LOG_ACTIONS = { create: 'إضافة', update: 'تعديل', delete: 'حذف' };
export const LOG_KINDS = { payment: 'شهرية', donation: 'تبرع', expense: 'مصروف', plan: 'ترتيبات خادم', config: 'إعدادات الماليات' };

