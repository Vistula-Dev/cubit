/** Whether editor HTML contains anything besides markup and blank space. */
export function hasText(html: string): boolean {
  return !!html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, '')
    .trim()
}
