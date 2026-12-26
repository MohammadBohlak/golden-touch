/** المسارات المتاحة بلا تسجيل دخول — قائمة واحدة */
const PUBLIC_ROUTES = ['/login']

export default defineNuxtRouteMiddleware(async (to) => {
  // بوابة الزبون: جلسة مستقلة تديرها صفحتها، ولا تُطلب لها جلسة الطاقم أصلاً
  if (isPortalPath(to.path)) return

  const auth = useAuthStore()
  // قبل أي await: بعده يعيد Pinia على الخادم مخزن طلب آخر متزامن (توجيه خاطئ) أو لا شيء (500)
  const { has } = usePermission()
  // httpOnly فلا يُرى إلا على الخادم، ويكفي: الرابط الرئيسي يُفتح منه
  const isCustomer =
    import.meta.server && Boolean(useCookie(PORTAL_COOKIE, { readonly: true }).value)
  const isPublic = PUBLIC_ROUTES.includes(to.path)

  if (!auth.loaded) await auth.fetchMe()

  if (!auth.user) {
    if (isPublic) return
    // رابط واحد للجميع: الطاقم إلى الجدول، والزبون الداخل إلى صفحته، وغيرهما إلى الدخول
    if (to.path === '/') return navigateTo(isCustomer ? '/book' : '/login', { replace: true })
    return navigateTo({ path: '/login', query: { redirect: to.fullPath } })
  }

  if (to.path === '/login') return navigateTo(safeRedirect(to.query.redirect), { replace: true })

  if (to.meta.permission && !has(to.meta.permission)) {
    if (import.meta.client) useToast().error('ليس لديك صلاحية لفتح هذه الصفحة')
    return navigateTo(to.path === '/' ? '/account' : '/', { replace: true })
  }
})
