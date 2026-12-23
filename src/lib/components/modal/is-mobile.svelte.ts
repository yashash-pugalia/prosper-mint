import { MediaQuery } from "svelte/reactivity";

// Matches Tailwind's `sm` breakpoint: below it modals become bottom sheets.
export const isMobile = new MediaQuery("max-width: 639px");
