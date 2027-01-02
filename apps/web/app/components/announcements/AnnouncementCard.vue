<script setup lang="ts">
import type { Announcement } from '~/types/api'

/** إشعار أُرسل: نصّه، ومتى، وإلى كم زبون، وكم قرأه */
defineProps<{ item: Announcement; timezone: string; busy: boolean; disabled: boolean }>()
defineEmits<{ withdraw: [] }>()
</script>

<template>
  <article
    class="flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card"
  >
    <div>
      <div class="flex items-start gap-3">
        <h3 class="min-w-0 flex-1 leading-snug font-bold wrap-anywhere">{{ item.title }}</h3>
        <Transition name="pop">
          <AppBadge v-if="item.withdrawnAt" icon="undo">مسحوب</AppBadge>
        </Transition>
      </div>
      <p class="mt-1 text-[15px] leading-relaxed wrap-anywhere whitespace-pre-line">
        {{ item.body }}
      </p>
    </div>
    <dl class="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
      <div class="flex items-center gap-1.5">
        <dt><AppIcon name="clock" :size="16" /><span class="sr-only">وقت الإرسال</span></dt>
        <dd>
          {{ dayTimeLabel(item.createdAt, timezone)
          }}<template v-if="item.createdBy"> · {{ item.createdBy }}</template>
        </dd>
      </div>
      <div class="flex items-center gap-1.5">
        <dt><AppIcon name="users" :size="16" /><span class="sr-only">المستلمون</span></dt>
        <dd>
          أُرسل إلى {{ customersLabel(item.recipients)
          }}<template v-if="item.read !== null">، قرأه {{ item.read }}</template>
        </dd>
      </div>
    </dl>
    <ExpandTransition>
      <div v-if="item.read !== null">
        <AppButton
          variant="secondary"
          icon="undo"
          block
          class="border-fg-subtle"
          :loading="busy"
          :disabled="disabled"
          :aria-label="`سحب الإشعار: ${item.title}`"
          @click="$emit('withdraw')"
        >
          سحب
        </AppButton>
      </div>
    </ExpandTransition>
  </article>
</template>
