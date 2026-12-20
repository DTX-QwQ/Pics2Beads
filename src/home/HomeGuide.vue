<script setup lang="ts">
import WorkbenchIcon from '../components/WorkbenchIcon.vue'
import { guideSections } from './guide'

const icons = ['crop', 'ruler', 'palette', 'brush', 'list', 'export'] as const
</script>

<template>
  <section id="guide" aria-labelledby="guide-title" tabindex="-1">
    <div class="intro">
      <h2 id="guide-title">使用文档</h2>
      <p>从导入图片到摆好第一颗豆。</p>
      <slot />
    </div>
    <div class="chapters">
      <details v-for="(chapter, i) in guideSections" :key="chapter.id" :open="i === 0">
        <summary>
          <WorkbenchIcon :name="icons[i]" :size="23"/>
          {{ chapter.title }}
          <WorkbenchIcon name="plus" :size="21"/>
        </summary>
        <ol>
          <li v-for="step in chapter.steps" :key="step.title">
            <h3>{{ step.title }}</h3>
            <p>{{ step.text }}</p>
          </li>
        </ol>
        <aside><WorkbenchIcon name="info" :size="18"/>{{ chapter.tip }}</aside>
      </details>
    </div>
  </section>
</template>

<style scoped>
#guide {
  width: var(--width); margin-inline: auto; outline: none;
  display: grid; grid-template-columns: 38% 1fr;
  padding: clamp(84px, 10vw, 145px) 0;
  scroll-margin-top: calc(var(--nav-height) - 32px);
}
.intro { position: sticky; top: calc(var(--nav-height) + 52px); align-self: start; }
h2 { font-size: clamp(36px, 4.3vw, 62px); letter-spacing: -.04em; line-height: 1.2; color: inherit; }
p { color: var(--secondary); line-height: 1.8; }
.intro p { font-size: 18px; margin-block: 22px 36px; }
.chapters { min-width: 0; }
details { border-bottom: 1px solid var(--line); }
summary {
  display: flex; align-items: center; gap: 15px; cursor: pointer; list-style: none;
  padding-block: 27px; font-size: clamp(18px, 1.55vw, 23px); font-weight: 650;
}
summary::-webkit-details-marker { display: none; }
summary svg { color: var(--blue); }
summary svg:last-child { margin-left: auto; color: inherit; transition: transform .38s var(--elastic); }
summary:hover { color: var(--blue); }
details[open] summary svg:last-child { transform: rotate(45deg); }
ol { margin: 0; padding: 0; list-style: none; counter-reset: step; }
li { position: relative; padding: 0 0 21px 38px; counter-increment: step; }
li::before {
  position: absolute; left: 0; content: counter(step); width: 24px; height: 24px;
  display: grid; place-items: center; border-radius: 50%; font-size: 14px;
  color: var(--blue); background: #e8f3ff; font-weight: 650;
}
h3 { font-weight: 650; font-size: 17px; margin-bottom: 4px; }
aside {
  display: flex; align-items: flex-start; gap: 10px; padding: 16px 18px; margin: 2px 0 32px 38px;
  background: #f0f7ff; color: #265785; line-height: 1.7; font-size: 15px; border-radius: 14px;
}
aside svg { flex: none; margin-top: 4px; }
@media (max-width: 760px) {
  #guide { display: flex; flex-direction: column; padding-block: 72px; }
  .intro { position: static; width: 100%; margin-bottom: 20px; }
  .intro p { margin: 10px 0 0; font-size: 16px; }
  .intro :slotted(a) { display: none; }
  summary { padding-block: 21px; gap: 10px; }
  li { padding: 0 0 18px 32px; font-size: 15px; }
  h3 { font-size: 16px; }
  aside { margin: 0 0 24px; padding: 14px; font-size: 14px; }
}
</style>
