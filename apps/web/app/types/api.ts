/** أنواع العقد مع الـ API (المرجع: Swagger على /api/docs) */

export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  limit: number
}

export interface ApiErrorBody {
  statusCode: number
  message: string
  errors?: Record<string, string[]>
  /** رمز آلي (مثل PHONE_DUPLICATE) مع بياناته */
  code?: string
  data?: Record<string, unknown>
}

export interface RoleRef {
  id: number
  name: 'admin' | 'staff' | string
  label: string
}

export interface AuthUser {
  id: string
  name: string
  email: string
  phone: string | null
  role: RoleRef
  permissions: string[]
}

export interface User {
  id: string
  name: string
  email: string
  phone: string | null
  isActive: boolean
  lastLoginAt: string | null
  createdAt: string
  role: RoleRef
}

export interface Role extends RoleRef {
  permissions: { key: string; description: string }[]
  usersCount: number
}

export interface ShopSettings {
  shopName: string
  openTime: string
  closeTime: string
  slotMinutes: number
  timezone: string
  daysOff: number[]
  /** بوابة تسجيل الزبائن مفتوحة */
  customerPortalEnabled: boolean
  /** رقم واتساب لطلبات التسجيل؛ null = لا يظهر الزر للزبون */
  portalWhatsapp: string | null
  /** حجز الزبون لنفسه مفتوح */
  customerBookingEnabled: boolean
  /** تذكير الزبون قبل موعده بالدقائق؛ 0 = متوقف */
  customerReminderMinutes: number
  /** موقع الصالون؛ null = لم يُحدَّد */
  location: Coordinates | null
  today: string
}

export interface Coordinates {
  latitude: number
  longitude: number
}

// ───────────────────────── بوابة الزبون ─────────────────────────

export interface PortalInfo {
  shopName: string
  enabled: boolean
  /** null = لم يحدّده المدير */
  location: Coordinates | null
  /** null = رسم الطريق غير متاح (POST /portal/route ← 503) */
  contactEmail: string | null
}

export type RouteMode = 'foot' | 'car'

/** POST /portal/route */
export interface ShopRoute {
  /** بالأمتار */
  distance: number
  /** بالثواني */
  duration: number
  /** [خط العرض، خط الطول] من الزبون إلى الصالون */
  points: [number, number][]
}

export type RegistrationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED'

export interface PortalMe {
  name: string
  phone: string
  status: RegistrationStatus
  /** للمرفوض وحده */
  rejectReason?: string
  /** للمعلّق وحده وحين يحدّد المدير رقماً — غيابه يعني لا زر */
  whatsapp?: string
}

/** خدمة كما يراها الزبون: بلا سعر */
export interface PortalService {
  id: string
  name: string
  durationMinutes: number
}

export interface PortalDay {
  /** يوم الدوام YYYY-MM-DD */
  date: string
  closed: boolean
  /** بدايات متاحة بالترتيب؛ فارغة في يوم مفتوح = ممتلئ */
  times: string[]
}

export interface PortalAvailability {
  timezone: string
  durationMinutes: number
  cancelLeadMinutes: number
  days: PortalDay[]
}

export interface PortalBooking {
  id: string
  serviceName: string
  startAt: string
  endAt: string
  durationMinutes: number
  status: BookingStatus
  /** ما حجزه بنفسه وضمن المهلة؛ تُحسب في الخادم */
  canCancel: boolean
}

export interface PortalBookings {
  timezone: string
  items: PortalBooking[]
  lastServiceId: string | null
  /** سبب تعذّر الحجز الآن (الحد أو الإيقاف)؛ غيابه يعني أن الحجز متاح */
  blocked?: { code: string; message: string }
}

/** إشعار في جرس الزبون. القراءة للزبون لا للجهاز */
export interface PortalNotification {
  id: string
  type: 'ANNOUNCEMENT' | 'BOOKING_CHANGED' | 'BOOKING_REMINDER'
  title: string
  body: string
  /** مسار داخلي يفتحه النقر */
  url: string
  createdAt: string
  read: boolean
}

export interface PortalNotifications {
  items: PortalNotification[]
  unread: number
  /** تُمرَّر كما هي في `before` لجلب الأقدم؛ null = لا أقدم */
  next: string | null
}

// ───────────────────────── إشعارات المدير للزبائن ─────────────────────────

export interface AnnouncementCustomer {
  id: string
  name: string
  phone: string | null
  /** له جهاز مفعّلة عليه الإشعارات */
  push: boolean
}

export interface AnnouncementAudience {
  /** أصحاب الحسابات المقبولة وحدهم */
  customers: AnnouncementCustomer[]
  remainingToday: number
  dailyLimit: number
}

export interface AnnouncementBody {
  /** معرّف المحاولة: إعادة الإرسال به لا ترسل ثانية */
  requestId: string
  title: string
  body: string
  audience: 'ALL' | 'SELECTED'
  /** مع SELECTED فقط */
  customerIds?: string[]
}

export interface Announcement {
  id: string
  title: string
  body: string
  audience: 'ALL' | 'SELECTED'
  recipients: number
  /** كم زبوناً قرأه؛ null = سُحب أو مضى عليه 90 يوماً */
  read: number | null
  withdrawnAt: string | null
  createdAt: string
  createdBy: string | null
}

/** طلب تسجيل كما يراه المراجِع (`registrations.review`) */
export interface RegistrationItem {
  id: string
  name: string
  phone: string
  status: RegistrationStatus
  /** سبب آخر رفض؛ يبقى بعد إعادة الإرسال */
  rejectReason: string | null
  requestedAt: string
  reviewedAt: string | null
  /** الزبون المرتبط بعد القبول */
  customer: { id: string; name: string } | null
  reviewedBy: { id: string; name: string } | null
  /** زبائن مسجّلون بهاتف الطلب نفسه */
  matches: { id: string; name: string }[]
}

/** REVIEWED = كل ما ليس معلّقاً */
export type RegistrationListStatus = RegistrationStatus | 'REVIEWED'

/**
 * جسم القبول: `{}` ينشئ زبوناً إن لم يكن الهاتف مسجّلاً، وإلا 409 (`PHONE_DUPLICATE`)
 * فيُعاد الإرسال بأحد الاختيارين.
 */
export type ApproveRegistrationBody =
  /** useRequestName: اعتماد الاسم الذي كتبه الزبون (يتطلب customers.update) */
  { customerId?: string; useRequestName?: true } | { createNew?: true }

export interface Service {
  id: string
  name: string
  /** غائب عمّن لا يملك finance.read */
  price?: number
  durationMinutes: number
  isActive: boolean
  sortOrder: number
  createdAt: string
}

export interface CustomerRef {
  id: string
  name: string
  phone: string | null
}

export interface Customer extends CustomerRef {
  notes: string | null
  createdAt: string
  /** غائبان عمّن لا يملك bookings.history */
  visits?: number
  lastVisitAt?: string | null
}

export type BookingStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED'

export interface Booking {
  id: string
  customerId: string
  serviceId: string
  serviceName: string
  /** غائب عمّن لا يملك finance.read */
  price?: number
  durationMinutes: number
  startAt: string
  endAt: string
  status: BookingStatus
  /** غائب عمّن لا يملك finance.read */
  paidAmount?: number | null
  notes: string | null
  cancelReason: string | null
  completedAt: string | null
  cancelledAt: string | null
  createdAt: string
  /** الحجز الدوري الذي ولّد هذا الموعد (null = حجز عادي) */
  recurringId: string | null
  /** عُدّل يدوياً فلا تعيد كتابته تعديلات السلسلة */
  recurringEdited: boolean
  /** CUSTOMER = حجزه الزبون من حسابه */
  source: 'STAFF' | 'CUSTOMER'
  customer: CustomerRef
  createdBy: { id: string; name: string } | null
}

/** حجز أو إلغاء قام به زبون ولم يره الموظف بعد — GET /staff-events/new */
export interface StaffEvent {
  id: string
  type: 'CUSTOMER_BOOKING_CREATED' | 'CUSTOMER_BOOKING_CANCELLED'
  createdAt: string
  booking: Booking
}

/** الأقدم أولاً وبحد أقصى 20؛ `total` كل الجديد */
export interface NewStaffEvents {
  items: StaffEvent[]
  total: number
}

export interface CustomerDetails extends CustomerRef {
  notes: string | null
  createdAt: string
  stats: {
    upcoming: number
    /** bookings.history */
    visits?: number
    lastVisitAt?: string | null
    cancelled?: number
    /** finance.read */
    totalSpent?: number
  }
  bookings: Booking[]
}

export interface TimeRange {
  start: string
  end: string
}

export interface Gap extends TimeRange {
  minutes: number
  past: boolean
}

export interface DaySchedule {
  date: string
  timezone: string
  slotMinutes: number
  closed: boolean
  window: TimeRange
  now: string
  bookings: Booking[]
  gaps: Gap[]
  summary: {
    total: number
    active: number
    completed: number
    cancelled: number
    /** finance.read */
    revenue?: number
    expected?: number
  }
}

export type SlotState = 'available' | 'booked' | 'conflict' | 'past'

export interface Slot extends TimeRange {
  state: SlotState
  bookingId?: string
}

export interface Availability {
  date: string
  timezone: string
  closed: boolean
  durationMinutes: number
  stepMinutes: number
  window: TimeRange
  slots: Slot[]
}

export interface StatsTotals {
  bookings: number
  completed: number
  active: number
  cancelled: number
  customers: number
  revenue: number
  workMinutes: number
  avgTicket: number
  cancellationRate: number
}

export interface StatsSummary {
  range: { from: string; to: string; days: number }
  previousRange: { from: string; to: string }
  totals: StatsTotals
  previous: StatsTotals
  series: {
    granularity: 'day' | 'week' | 'month'
    points: { key: string; revenue: number; completed: number }[]
  }
  byHour: number[]
  byWeekday: number[]
  topCustomers: {
    customerId: string
    visits: number
    spent: number
    customer: CustomerRef | null
  }[]
  topServices: { serviceId: string; name: string; count: number; revenue: number }[]
}

// ───────────────────────── الحجوزات الدورية ─────────────────────────
// مرجعها Swagger: /api/docs → recurring-bookings. القالب بلا أي حقل مالي.

/** سبب تعذّر إنشاء موعد متوقّع */
export type RecurringIssueReason = 'CLOSED' | 'OUTSIDE_HOURS' | 'SERVICE_UNAVAILABLE' | 'CONFLICT'

export interface RecurringIssue {
  /** يوم الدوام YYYY-MM-DD */
  date: string
  /** رقم الموعد منذ البداية (يبدأ من 0) */
  k: number
  reason: RecurringIssueReason
}

/** ACTIVE: تُولَّد مواعيدها · ENDED: بلغت تاريخ نهايتها · STOPPED: أوقفها المستخدم */
export type RecurringStatus = 'ACTIVE' | 'ENDED' | 'STOPPED'

export interface RecurringSeries {
  id: string
  customer: CustomerRef
  /** 0 = الأحد … 6 = السبت */
  weekday: number
  startDate: string
  /** HH:mm بتوقيت الصالون */
  startTime: string
  intervalWeeks: number
  endDate: string | null
  notes: string | null
  status: RecurringStatus
  stoppedAt: string | null
  createdAt: string
  /** بالترتيب؛ التكرار مسموح (التناوب) */
  services: { id: string; name: string; durationMinutes: number }[]
  next: { date: string; startAt: string; serviceName: string } | null
  issues: RecurringIssue[]
}

/** تفاصيل سلسلة: المواعيد القادمة حجوزات عادية (المال فيها لمن يملك finance.read فقط) */
export interface RecurringDetails extends RecurringSeries {
  upcoming: Booking[]
}

/** استجابة الإنشاء والتعديل والإيقاف */
export interface RecurringMutation {
  series: RecurringDetails
  created: number
  removed: number
  keptEdited: number
}

export interface RecurringPreview {
  occurrences: {
    date: string
    startAt: string
    endAt: string
    serviceId: string
    serviceName: string
  }[]
  issues: RecurringIssue[]
  /** مواعيد قائمة ستُحذف (عند التعديل) */
  removeCount: number
  /** مواعيد قادمة عُدّلت يدوياً وستبقى */
  keptEdited: number
}

/** إشعارات المواعيد (Web Push) — GET /push/public-key و POST /push/test */
export interface PushPublicKey {
  publicKey: string
}

export interface PushTestResult {
  /** عدد أجهزتي المشتركة */
  devices: number
  sent: number
  /** اشتراكات سقطت فحُذفت (حُذف التطبيق أو أُلغي الإذن) */
  removed: number
  failed: number
}
