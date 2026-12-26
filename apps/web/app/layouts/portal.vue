<script setup lang="ts">
const route = useRoute()
useHead({ title: () => (route.meta.title as string | undefined) ?? 'الزبائن' })
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-canvas">
    <header
      class="bg-ink-950 px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-16 text-center text-white"
    >
      <img
        src="/logo.webp"
        alt="Golden Touch"
        width="176"
        height="142"
        class="mx-auto h-auto w-32"
      />
    </header>

    <main
      id="main"
      tabindex="-1"
      class="relative -mt-10 flex flex-1 justify-center px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] outline-none"
    >
      <div class="w-full max-w-md">
        <slot />
      </div>
    </main>
    <ToastViewport />
    <ConfirmDialog />
  </div>
</template>
