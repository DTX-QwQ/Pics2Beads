<script setup lang="ts">
type Icon = 'image' | 'import' | 'replace' | 'file' | 'info' | 'shield' | 'frame' | 'warning' | 'drop' | 'palette' | 'grid' | 'export' | 'settings' | 'list'
  | 'pointer' | 'brush' | 'eraser' | 'picker' | 'pan' | 'undo' | 'redo' | 'minus' | 'plus' | 'folder' | 'save'
  | 'crop' | 'lock' | 'unlock' | 'close' | 'chevron' | 'ruler' | 'effects' | 'exit'
defineProps<{ name: Icon; size?: number }>()
</script>

<template>
  <svg :width="size ?? 20" :height="size ?? 20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g v-if="name === 'image'">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.3" cy="9" r="1.3" /><path d="m4 16 4.5-4 3.2 2.7 3.8-4.3L21 16" />
    </g>
    <g v-else-if="name === 'import'"><path d="M12 15V3.5m-4 4 4-4 4 4M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></g>
    <g v-else-if="name === 'folder'"><path d="M3 17V6a2 2 0 0 1 2-2h4l2.5 3H18a2 2 0 0 1 2 2v1M3 17l2-6a1.5 1.5 0 0 1 1.5-1H22l-2.5 8a2 2 0 0 1-2 1.5H5A2 2 0 0 1 3 17Z" /></g>
    <g v-else-if="name === 'save'"><path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 3v6h7V3M7 21v-8h10v8" /></g>
    <g v-else-if="name === 'export'"><path d="M12 3.5v12m-4-4 4 4 4-4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></g>
    <g v-else-if="name === 'grid'"><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M9 4v16m6-16v16M4 9h16M4 15h16" /></g>
    <g v-else-if="name === 'settings'"><path d="M4 7h5m5 0h6M4 17h9m5 0h2" /><circle cx="11.5" cy="7" r="2.5" /><circle cx="15.5" cy="17" r="2.5" /></g>
    <g v-else-if="name === 'list'"><rect x="3.5" y="4" width="5" height="5" rx="1" /><rect x="3.5" y="15" width="5" height="5" rx="1" /><path d="M12 6.5h8M12 17.5h8" /></g>
    <g v-else-if="name === 'replace'"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" /></g>
    <path v-else-if="name === 'exit'" d="M11 4h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7M15 12H3m5-5-5 5 5 5" />
    <g v-else-if="name === 'file'"><path d="M7 3.5h7l4.5 4.7V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z" /><path d="M13.5 4v5H18M9 13h6m-6 3h4" /></g>
    <g v-else-if="name === 'palette'"><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></g>
    <g v-else-if="name === 'info'"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><circle cx="12" cy="8" r=".8" fill="currentColor" stroke="none" /></g>
    <g v-else-if="name === 'shield'"><path d="m12 3 7.5 3v5c0 4.7-3.2 7.9-7.5 10-4.3-2.1-7.5-5.3-7.5-10V6Z" /><path d="m8.7 11.6 2.2 2.2 4.4-4.6" /></g>
    <g v-else-if="name === 'frame'"><path d="M3.5 9V4h5m7 0h5v5m0 6v5h-5m-7 0h-5v-5" /><path d="M9 12h6" /></g>
    <path v-else-if="name === 'pointer'" d="m5 3 14 10-7 .9 3.5 6.1-3 1.5-3.4-6.2L5 20Z" />
    <g v-else-if="name === 'brush'"><path d="m4 15.5 11.7-11.7a2.1 2.1 0 0 1 3 0l1.5 1.5a2.1 2.1 0 0 1 0 3L8.5 20l-6 1.5zM14 5.5 18.5 10M4 15.5 8.5 20" /></g>
    <g v-else-if="name === 'eraser'"><path d="m3.6 13.7 9.6-9.6a2 2 0 0 1 2.8 0l4 4a2 2 0 0 1 0 2.8L11 20H8l-4.4-3.5a2 2 0 0 1 0-2.8ZM8 9.5l6.5 6.5M11 20h10" /></g>
    <g v-else-if="name === 'picker'"><path d="m13.7 6.8 3.2-3.2a2.5 2.5 0 0 1 3.5 3.5l-3.2 3.2M11.5 5.5l7 7M13 7l-9 9-.8 4.8L8 20l9-9" /></g>
    <g v-else-if="name === 'pan'"><path d="M8 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v5c0 4-2 7-6 7h-1c-2 0-3.5-.9-5-2.8L3.8 13a1.6 1.6 0 0 1 2.4-2Z" /></g>
    <g v-else-if="name === 'undo'"><path d="m8 4-5 5 5 5M4 9h10a6 6 0 0 1 0 12" /></g>
    <g v-else-if="name === 'redo'"><path d="m16 4 5 5-5 5m4-5H10a6 6 0 0 0 0 12" /></g>
    <g v-else-if="name === 'minus'"><path d="M5 12h14" /></g>
    <g v-else-if="name === 'plus'"><path d="M5 12h14m-7-7v14" /></g>
    <path v-else-if="name === 'crop'" d="M6 2v14a2 2 0 0 0 2 2h14M2 6h2m5 0h7a2 2 0 0 1 2 2v7m0 5v2" />
    <g v-else-if="name === 'lock' || name === 'unlock'">
      <rect x="5" y="10" width="14" height="11" rx="3" /><path d="M12 14.5v2.2" />
      <path :d="name === 'lock' ? 'M8 10V7a4 4 0 0 1 8 0v3' : 'M8 10V7a4 4 0 0 1 8 0'" />
    </g>
    <path v-else-if="name === 'close'" d="M6 6l12 12M18 6 6 18" />
    <path v-else-if="name === 'chevron'" d="m6 9 6 6 6-6" />
    <g v-else-if="name === 'ruler'" transform="rotate(-42 12 12)">
      <rect x="2" y="7" width="20" height="10" rx="2" /><path d="M6 7v4m4-4v2.5M14 7v4m4-4v2.5" />
    </g>
    <path v-else-if="name === 'effects'" d="m10 4 2.3 6.7L19 13l-6.7 2.3L10 22l-2.3-6.7L1 13l6.7-2.3L10 4ZM19 2v6m-3-3h6" />
    <g v-else-if="name === 'warning'"><path d="m10.5 4.4-8 13.9A1.6 1.6 0 0 0 4 20.7h16a1.6 1.6 0 0 0 1.5-2.4l-8-13.9a1.7 1.7 0 0 0-3 0Z" /><path d="M12 9v4.4m0 3v.1" /></g>
    <g v-else><rect x="3" y="3" width="13" height="13" rx="2" stroke-dasharray="3 3" /><path d="m10 10 4 11 2.1-4.6L21 14Z" /></g>
  </svg>
</template>
