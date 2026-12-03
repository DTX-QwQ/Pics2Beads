<script setup lang="ts">
type Icon = 'image' | 'import' | 'replace' | 'file' | 'info' | 'shield' | 'frame' | 'warning' | 'drop' | 'palette' | 'grid' | 'export' | 'settings' | 'list'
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
    <g v-else-if="name === 'export'"><path d="M12 3.5v12m-4-4 4 4 4-4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></g>
    <g v-else-if="name === 'grid'"><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M9 4v16m6-16v16M4 9h16M4 15h16" /></g>
    <g v-else-if="name === 'settings'"><path d="M4 7h5m5 0h6M4 17h9m5 0h2" /><circle cx="11.5" cy="7" r="2.5" /><circle cx="15.5" cy="17" r="2.5" /></g>
    <g v-else-if="name === 'list'"><rect x="3.5" y="4" width="5" height="5" rx="1" /><rect x="3.5" y="15" width="5" height="5" rx="1" /><path d="M12 6.5h8M12 17.5h8" /></g>
    <g v-else-if="name === 'replace'"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" /></g>
    <g v-else-if="name === 'file'"><path d="M7 3.5h7l4.5 4.7V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z" /><path d="M13.5 4v5H18M9 13h6m-6 3h4" /></g>
    <g v-else-if="name === 'palette'"><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></g>
    <g v-else-if="name === 'info'"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><circle cx="12" cy="8" r=".8" fill="currentColor" stroke="none" /></g>
    <g v-else-if="name === 'shield'"><path d="m12 3 7.5 3v5c0 4.7-3.2 7.9-7.5 10-4.3-2.1-7.5-5.3-7.5-10V6Z" /><path d="m8.7 11.6 2.2 2.2 4.4-4.6" /></g>
    <g v-else-if="name === 'frame'"><path d="M3.5 9V4h5m7 0h5v5m0 6v5h-5m-7 0h-5v-5" /><path d="M9 12h6" /></g>
    <g v-else-if="name === 'warning'"><path d="m10.5 4.4-8 13.9A1.6 1.6 0 0 0 4 20.7h16a1.6 1.6 0 0 0 1.5-2.4l-8-13.9a1.7 1.7 0 0 0-3 0Z" /><path d="M12 9v4.4m0 3v.1" /></g>
    <g v-else><rect x="3" y="3" width="13" height="13" rx="2" stroke-dasharray="3 3" /><path d="m10 10 4 11 2.1-4.6L21 14Z" /></g>
  </svg>
</template>
