<script setup lang="ts">
import type { AnnouncementCustomer } from '~/types/api'

/** اختيار زبائن من أصحاب الحسابات المقبولة */
const props = defineProps<{ customers: AnnouncementCustomer[] }>()
const open = defineModel<boolean>('open', { default: false })
const selected = defineModel<string[]>('selected', { required: true })

const search = ref('')
const found = computed(() => searchCustomers(props.customers, search.value))
watch(open, (isOpen) => {
  if (isOpen) search.value = ''
})
</script>

<template>
  <AppModal v-model:open="open" title="اختيار الزبائن" description="أصحاب الحسابات المقبولة">
    <div class="flex flex-col gap-3">
      <SearchInput
        v-model="search"
        placeholder="ابحث بالاسم أو رقم الهاتف"
        input-class="border-fg-subtle placeholder:text-fg-muted"
      />
      <FadeTransition>
        <p v-if="!found.length" key="none" class="py-6 text-center text-[15px] text-fg-muted">
          لا يوجد زبون مطابق
        </p>
        <ul v-else key="list" class="divide-y divide-line">
          <li v-for="customer in found" :key="customer.id">
            <label class="flex min-h-14 cursor-pointer items-center gap-3 py-2">
              <input
                v-model="selected"
                type="checkbox"
                :value="customer.id"
                class="size-6 shrink-0 accent-ink-950"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-bold wrap-anywhere">{{ customer.name }}</span>
                <span v-if="customer.phone" class="block text-sm text-fg-muted">
                  <bdi dir="ltr" class="tabular-nums">{{ customer.phone }}</bdi>
                </span>
              </span>
              <AppBadge v-if="customer.push" icon="bell">على الهاتف</AppBadge>
            </label>
          </li>
        </ul>
      </FadeTransition>
    </div>
    <template #footer>
      <AppButton
        variant="secondary"
        class="border-fg-subtle"
        :disabled="!selected.length"
        @click="selected = []"
      >
        إلغاء الاختيار
      </AppButton>
      <AppButton icon="check" @click="open = false">
        {{ selected.length ? `تم (${selected.length})` : 'تم' }}
      </AppButton>
    </template>
  </AppModal>
</template>
