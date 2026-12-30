---
name: your-ui-is-ass
description: Use when adding new UI elements or substantially changing existing ones.
---

# Your UI Is Ass

You are implementing a new UI element. There is a high chance that your first attempt would be ass. To prevent it, consider the aspects described in this document.

## Semantics

The project has a theme and other established visual elements (cards, icons, etc.). Use them as required, and only invent new solutions where existing ones prove insufficient. Never hardcode colors or use the Tailwind default palette.

## Visual hierarchy

Not all elements are equally important. Usually, the logic of the task allows you to identify which actions and elements are the most relevant. Give more weight to them: use a strong button variant, make text larger, or otherwise make them pop out. For less important elements, use less powerful options like regular text or ghost buttons.

## Order

Within views and modals, order the elements logically. The first element is almost always some form of title or header. Actions usually come right after the header or at the very end, or on the side in contexts where is makes sense (e.g. cards). Use judgment to order other sections. When in doubt, consider typical practices in other applications.

## Separation

Different ideas need to stay apart so the user can distinguish them. For instance, if a view has a header and 2 substantial items, the user should clearly see 3 sections without close examination. Cards, horizontal rules, and increased vertical spacing are all valid forms of separation.

Different elements close to each other should not blend. In particular, neighboring text elements with different functions (e.g. a label and the related entry) should be distinguished by size, color or style.

## Icons

Icons are very efficient for communicating simple ideas. Always consider using icons where they clearly convey intent (floppy disk for save, arrows for navigation, etc.). Always give icons a tooltip for accessibility. Be careful about using icons in non-standard ways. Remember combining an icon with a visible textual description is very strong and should be reserved for contextually important actions.

## Verbosity

Not every true statement deserves to be displayed. You have likely discussed many fine details of the implementation with the user. You should show the most important details in the interface: "does not create a commit" below a button is likely valuable. "Retries in 60 seconds if GitHub returns 429" is a minute detail users rarely care about. Exercise judgment to determine which information deserves inclusion in the UI. In borderline cases, you may also consider putting the information in a tooltip.

## Repetition

The user needs to get each information once and only once. There is no need to repeat the same concept. Be wary of putting redundant information in different forms: consider a modal whose title, body, and submit button all contain the phrase "Open Pull Request".

## Decoration

Don't even think about it. If an element does not serve a purpose (conveying information, organizing, separating), it must not exist.

## Looking nice

After considering all other factors, don't forget aesthetics. The resulting UI should end up looking nice. Ask the user for input if in doubt.
