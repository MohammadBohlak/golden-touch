<script setup lang="ts">
import type { Paginated, RegistrationItem } from '~/types/api'

definePageMeta({ title: 'طلبات التسجيل', permission: 'registrations.review' })

const { $api } = useNuxtApp()
const { timezone, today } = useShopTime()
const settings = useSettingsStore()
const toast = useToast()
const { confirm } = useConfirm()
const { count: pendingCount, refresh: refreshCount } = usePendingRegistrations()

type Scope = 'PENDING' | 'REVIEWED'
const scope = ref<Scope>('PENDING')
const scopes = computed(() => [
  { value: 'PENDING' as const, label: 'معلّقة', count: pendingCount.value },
  { value: 'REVIEWED' as const, label: 'تمت مراجعتها' },
])
const search = ref('')
const debounced = useDebounced(search)
const page = ref(1)
const limit = 20

const { data, loading, refreshing, errorMessage, execute, refresh } = useApiState(
  (signal, status: Scope, p: number, q: string) =>
    $api<Paginated<RegistrationItem>>('/registrations', {
      query: { status, page: p, limit, search: q || undefined },
      signal,
    }),
  {
    onSuccess: (result) => {
      // آخر طلب في الصفحة الأخيرة حُسم: نعود صفحة بدل عرض فراغ
      if (!result.items.length && page.value > 1) page.value -= 1
    },
  },
)
const switching = computed(() => loading.value && !refreshing.value)

watch(scope, () => {
  search.value = ''
  page.value = 1
})
watch(debounced, () => (page.value = 1))
// البحث لتبويب المراجَعة وحده، فلا يُمرَّر للمعلّقة ولو تأخّر تصفيره (debounce)
const query = computed(() => (scope.value === 'REVIEWED' ? debounced.value : ''))
watch([scope, page, query], ([s, p, q]) => execute(s, p, q))

// طلب جديد (العدّاد يتغيّر دورياً من التخطيط) أو عودة إلى الصفحة: تحديث صامت
watch(pendingCount, (value) => {
  if (scope.value === 'PENDING' && data.value && value !== data.value.total) void refresh()
})
const onVisibility = () => {
  if (document.visibilityState === 'visible') void refresh()
}
onMounted(() => {
  void execute(scope.value, page.value, query.value)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

const selected = ref<RegistrationItem | null>(null)
const approveOpen = ref(false)
const rejectOpen = ref(false)

function openApprove(item: RegistrationItem) {
  selected.value = item
  approveOpen.value = true
}
function openReject(item: RegistrationItem) {
  selected.value = item
  rejectOpen.value = true
}
function onDone() {
  void refresh()
  void refreshCount()
}

async function revoke(item: RegistrationItem) {
  const agreed = await confirm({
    title: `إيقاف وصول ${item.name}؟`,
    message: 'لن يدخل حسابه من أي جهاز. بياناته وحجوزاته تبقى كما هي.',
    confirmLabel: 'إيقاف الوصول',
    tone: 'danger',
  })
  if (!agreed) return
  try {
    await $api(`/registrations/${item.id}/revoke`, { method: 'POST' })
    toast.success('أُوقف الوصول')
  } catch (error) {
    toast.error(toApiError(error).message)
  }
  onDone()
}

const emptyState = computed(() => {
  if (query.value) return { title: 'لا يوجد طلب مطابق' }
  if (scope.value === 'REVIEWED') return { title: 'لا توجد طلبات سابقة' }
  const closed = settings.settings?.customerPortalEnabled === false
  return {
    title: 'لا توجد طلبات معلّقة',
    description: closed ? 'تسجيل الزبائن عبر الموقع متوقف حالياً.' : undefined,
  }
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeader title="طلبات التسجيل" />

    <SegmentedControl v-model="scope" :options="scopes" label="عرض الطلبات" />

    <ExpandTransition>
      <SearchInput
        v-if="scope === 'REVIEWED'"
        v-model="search"
        placeholder="ابحث بالاسم أو رقم الهاتف"
        input-class="border-fg-subtle placeholder:text-fg-muted"
      />
    </ExpandTransition>

    <FadeTransition>
      <LoadingState v-if="!data && !errorMessage" key="loading" :rows="3" />
      <ErrorState v-else-if="errorMessage" key="error" :message="errorMessage" @retry="refresh" />
      <EmptyState
        v-else-if="data && !data.items.length"
        key="empty"
        icon="user-plus"
        v-bind="emptyState"
      />
      <ListTransition
        v-else-if="data"
        key="list"
        tag="ul"
        :class="
          cn('relative grid gap-2.5 transition-opacity md:grid-cols-2', switching && 'opacity-60')
        "
        appear
        :stagger="35"
      >
        <li v-for="item in data.items" :key="item.id">
          <RegistrationCard
            :item="item"
            :today="today"
            :timezone="timezone"
            @approve="openApprove(item)"
            @reject="openReject(item)"
            @revoke="revoke(item)"
          />
        </li>
      </ListTransition>
    </FadeTransition>

    <AppPagination
      v-if="data"
      v-model="page"
      :total="data.total"
      :limit="limit"
      :disabled="loading"
    />

    <ApproveDialog v-model:open="approveOpen" :registration="selected" @done="onDone" />
    <RejectDialog v-model:open="rejectOpen" :registration="selected" @done="onDone" />
  </div>
</template>
