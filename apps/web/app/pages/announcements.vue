<script setup lang="ts">
import type { Announcement, AnnouncementAudience, Paginated } from '~/types/api'

definePageMeta({ title: 'إشعارات الزبائن', permission: 'announcements.manage' })

const { $api } = useNuxtApp()
const { timezone } = useShopTime()
const toast = useToast()
const { confirm } = useConfirm()

const page = ref(1)
const limit = 10
const withdrawing = ref<string | null>(null)

const audience = useApiState(
  (signal) => $api<AnnouncementAudience>('/announcements/audience', { signal }),
  { immediate: true },
)
const history = useApiState(
  (signal, p: number) =>
    $api<Paginated<Announcement>>('/announcements', { query: { page: p, limit }, signal }),
  { immediate: [1] },
)
const { data: people, errorMessage: peopleError, loading: peopleLoading } = audience
const { data: sent, errorMessage: sentError, loading, refreshing } = history
watch(page, (p) => void history.execute(p))

function reload() {
  void audience.refresh()
  void history.refresh()
}
function onSent() {
  void audience.refresh()
  if (page.value === 1) void history.refresh()
  else page.value = 1
}

// «قرأه» والمقبولون الجدد يتغيّران والصفحة في الخلفية
const onVisibility = () => {
  if (document.visibilityState === 'visible') reload()
}
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

async function withdraw(item: Announcement) {
  const agreed = await confirm({
    title: 'سحب هذا الإشعار؟',
    message: 'يُحذف من صفحات الزبائن. وما ظهر على الهواتف يبقى، ويبقى محسوباً من حد اليوم.',
    confirmLabel: 'سحب',
    tone: 'danger',
  })
  if (!agreed) return
  withdrawing.value = item.id
  try {
    await $api(`/announcements/${item.id}/withdraw`, { method: 'POST' })
    toast.success('سُحب الإشعار')
  } catch (error) {
    toast.error(toApiError(error).message)
  }
  await history.refresh()
  withdrawing.value = null
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeader title="إشعارات الزبائن" subtitle="تصل أصحاب الحسابات على هواتفهم وفي صفحتهم" />

    <FadeTransition>
      <ErrorState
        v-if="!people && peopleError"
        key="error"
        :message="peopleError"
        :retrying="peopleLoading"
        @retry="audience.refresh"
      />
      <LoadingState v-else-if="!people" key="loading" variant="spinner" />
      <AnnouncementForm v-else key="form" :audience="people" @sent="onSent" @failed="reload" />
    </FadeTransition>

    <section class="flex flex-col gap-3" aria-labelledby="sent-title">
      <h2 id="sent-title" class="mt-2 text-lg font-extrabold">ما أُرسل سابقاً</h2>
      <FadeTransition>
        <ErrorState
          v-if="!sent && sentError"
          key="error"
          :message="sentError"
          :retrying="loading"
          @retry="history.refresh"
        />
        <LoadingState v-else-if="!sent" key="loading" :rows="2" />
        <EmptyState
          v-else-if="!sent.items.length"
          key="empty"
          icon="bell"
          title="لم يُرسَل إشعار بعد"
        />
        <ListTransition
          v-else
          key="list"
          tag="ul"
          :class="
            cn(
              'relative grid gap-2.5 transition-opacity md:grid-cols-2',
              loading && !refreshing && 'opacity-60',
            )
          "
          appear
          :stagger="35"
        >
          <li v-for="item in sent.items" :key="item.id">
            <AnnouncementCard
              :item="item"
              :timezone="timezone"
              :busy="withdrawing === item.id"
              :disabled="withdrawing !== null"
              @withdraw="withdraw(item)"
            />
          </li>
        </ListTransition>
      </FadeTransition>
      <AppPagination
        v-if="sent"
        v-model="page"
        :total="sent.total"
        :limit="limit"
        :disabled="loading"
      />
    </section>
  </div>
</template>
