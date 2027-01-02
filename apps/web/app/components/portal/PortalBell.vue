<script setup lang="ts">
/** جرس الزبون وعليه عدد غير المقروء، يفتح صفحة الإشعارات */
const count = usePortalUnread()
</script>

<template>
  <AppButton
    to="/book/notifications"
    variant="secondary"
    size="icon"
    class="size-12 shrink-0 border-fg-subtle"
    :aria-label="count ? `الإشعارات، ${unreadLabel(count)}` : 'الإشعارات'"
  >
    <AppIcon name="bell" :size="24" />
    <span class="absolute end-0.5 top-0.5 flex" aria-hidden="true">
      <CountBadge :count="count" label="" />
    </span>
  </AppButton>
</template>
