<template>
  <section class="studios-strip" aria-label="创作工坊">
    <component
      :is="studio.status === 'ready' ? 'button' : 'article'"
      v-for="studio in STUDIOS"
      :key="studio.id"
      :type="studio.status === 'ready' ? 'button' : undefined"
      class="dashboard-page__card glass-card studios-strip__card"
      :class="`studios-strip__card--${studio.status}`"
      @click="handleOpenStudio(studio)"
    >
      <div class="studios-strip__top">
        <span class="studios-strip__icon" :class="{ 'studios-strip__icon--ready': studio.status === 'ready' }">
          <base-icon :icon="studio.icon" :size="18" aria-hidden="true" />
        </span>
        <span class="studios-strip__badge" :class="{ 'studios-strip__badge--ready': studio.status === 'ready' }">
          {{ studio.status === 'ready' ? '已就绪' : '规划中' }}
        </span>
      </div>
      <div class="studios-strip__body">
        <strong class="studios-strip__title">{{ studio.name }}</strong>
        <span class="studios-strip__sub">{{ studio.subtitle }}</span>
      </div>
      <span class="studios-strip__footer" :class="{ 'studios-strip__footer--ready': studio.status === 'ready' }">
        <span>{{ studio.status === 'ready' ? '开始创作' : '即将推出' }}</span>
        <base-icon
          v-if="studio.status === 'ready'"
          icon="ArrowRight"
          :size="14"
          class="studios-strip__arrow"
          aria-hidden="true"
        />
      </span>
    </component>
  </section>
</template>

<script setup lang="ts">
import { STUDIOS } from '@/constants';
import type { StudioRegistration } from '@/types';

const router = useRouter();

const handleOpenStudio = (studio: StudioRegistration): void => {
  if (studio.status === 'ready') void router.push(studio.route);
};
</script>

<style lang="scss" src="./studios-strip.scss" scoped></style>
