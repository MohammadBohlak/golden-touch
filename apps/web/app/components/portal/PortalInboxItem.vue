<script setup lang="ts">
import type { PortalNotification } from '~/types/api'

/**
 * إشعار في صفحة الزبون. غير المقروء بنقطة ونص غامق وزر. الموعد يفتح «مواعيدي»، والإعلان يُعلَّم في
 * مكانه. النقر في أي موضع من البطاقة يكفي، والزر لمن يستعمل لوحة المفاتيح أو قارئ الشاشة.
 */
const props = defineProps<{ item: PortalNotification }>()
const emit = defineEmits<{ open: [] }>()

const card = useTemplateRef('card')
const aboutBooking = computed(() => props.item.type !== 'ANNOUNCEMENT')
const active = computed(() => aboutBooking.value || !props.item.read)

function open(event: MouseEvent) {
  if (!active.value) return
  // نص يحدّده الزبون لينسخه ليس نقراً
  if (event.detail && getSelection()?.toString()) return
  // زر الإعلان يختفي بعد التعليم، فيبقى التركيز في البطاقة
  if (!aboutBooking.value) card.value?.focus({ preventScroll: true })
  emit('open')
}
</script>

<template>
  <article
    ref="card"
    tabindex="-1"
    :class="
      cn(
        'flex items-start gap-3 rounded-2xl border p-4 outline-none',
        'transition-colors duration-(--motion-base) ease-out-soft',
        item.read ? 'border-line-strong bg-surface' : 'border-gold-700 bg-gold-50',
        active && 'cursor-pointer',
      )
    "
    @click="open"
  >
    <span
      class="grid size-10 shrink-0 place-items-center rounded-xl border border-line-strong bg-surface text-gold-800"
    >
      <AppIcon :name="inboxIcon(item.type)" :size="20" />
    </span>
    <div class="min-w-0 flex-1">
      <div class="flex items-start gap-2">
        <h2
          :class="
            cn('flex-1 leading-snug wrap-anywhere', item.read ? 'font-semibold' : 'font-extrabold')
          "
        >
          <span v-if="!item.read" class="sr-only">غير مقروء: </span>{{ item.title }}
        </h2>
        <Transition name="pop">
          <span
            v-if="!item.read"
            class="mt-1.5 size-2.5 shrink-0 rounded-full bg-red-800"
            aria-hidden="true"
          />
        </Transition>
      </div>
      <p class="mt-0.5 text-[15px] leading-relaxed wrap-anywhere whitespace-pre-line">
        {{ item.body }}
      </p>
      <p :class="cn('mt-1 text-sm tabular-nums', item.read ? 'text-fg-muted' : 'text-ink-700')">
        {{ dayTimeLabel(item.createdAt) }}
      </p>
      <AppButton
        v-if="aboutBooking"
        variant="secondary"
        icon-end="chevron-right"
        class="mt-2 border-fg-subtle"
      >
        مواعيدي
      </AppButton>
      <ExpandTransition v-else>
        <div v-if="!item.read" class="pt-2">
          <AppButton variant="secondary" icon="check" class="border-fg-subtle">
            تعليم كمقروء
          </AppButton>
        </div>
      </ExpandTransition>
    </div>
  </article>
</template>
