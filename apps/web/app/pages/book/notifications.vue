<script setup lang="ts">
import type { PortalNotification } from '~/types/api'

definePageMeta({ layout: 'portal', title: 'الإشعارات' })

// صفحة الحساب تعرض الحال: الدخول لمن انتهت جلسته، والسبب لمن أُوقف
const { list, loadingOlder, markingAll, markRead, markAllRead, loadOlder } = usePortalInbox(
  () => void navigateTo('/book', { replace: true }),
)
const { data, errorMessage, loading } = list
const heading = useTemplateRef('heading')

function open(item: PortalNotification) {
  void markRead(item)
  if (item.type !== 'ANNOUNCEMENT') void navigateTo('/book')
}

/** لما يختفي زره بعد النقر: ينتقل التركيز إلى العنوان ولا يضيع */
const focusHeading = () => heading.value?.focus({ preventScroll: true })

function readAll() {
  focusHeading()
  void markAllRead()
}
</script>

<template>
  <div class="flex flex-col gap-4 rounded-3xl bg-surface p-4 shadow-float sm:p-6">
    <div class="flex items-center gap-1">
      <AppButton
        to="/book"
        variant="ghost"
        size="icon"
        icon="chevron-left"
        aria-label="العودة إلى مواعيدي"
        class="-ms-2"
      />
      <h1 ref="heading" tabindex="-1" class="flex-1 text-xl font-extrabold outline-none">
        الإشعارات
      </h1>
    </div>

    <ExpandTransition>
      <div v-if="data?.unread" class="flex flex-wrap items-center justify-between gap-2">
        <p role="status" class="text-[15px] font-semibold">{{ unreadLabel(data.unread) }}</p>
        <AppButton
          variant="secondary"
          icon="check"
          class="border-fg-subtle"
          :disabled="markingAll"
          @click="readAll"
        >
          تعليم الكل كمقروء
        </AppButton>
      </div>
    </ExpandTransition>

    <FadeTransition>
      <ErrorState
        v-if="!data && errorMessage"
        key="error"
        :message="errorMessage"
        :retrying="loading"
        @retry="list.refresh"
      />
      <LoadingState v-else-if="!data" key="loading" :rows="3" />
      <EmptyState v-else-if="!data.items.length" key="empty" icon="bell" title="لا توجد إشعارات" />
      <div v-else key="list" class="flex flex-col gap-3">
        <ListTransition tag="ul" class="relative flex flex-col gap-3" appear :stagger="35">
          <li v-for="item in data.items" :key="item.id">
            <PortalInboxItem :item="item" @open="open(item)" />
          </li>
        </ListTransition>
        <ExpandTransition>
          <AppButton
            v-if="data.next"
            variant="secondary"
            block
            class="border-fg-subtle"
            :loading="loadingOlder"
            @click="loadOlder"
          >
            عرض الأقدم
          </AppButton>
        </ExpandTransition>
      </div>
    </FadeTransition>

    <PortalPushStop @stopped="focusHeading" />
  </div>
</template>
