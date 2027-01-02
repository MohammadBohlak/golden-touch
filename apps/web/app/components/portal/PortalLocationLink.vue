<script setup lang="ts">
/** زر صفحة موقع الصالون: يغيب حتى يحدّد المدير الموقع */
defineOptions({ inheritAttrs: false })
defineProps<{ located: boolean }>()
</script>

<template>
  <ExpandTransition>
    <AppButton
      v-if="located"
      to="/book/location"
      variant="secondary"
      size="lg"
      icon="map-pin"
      block
      v-bind="$attrs"
      :class="cn('border-fg-subtle', $attrs.class as string)"
    >
      موقع الصالون
    </AppButton>
  </ExpandTransition>
</template>
