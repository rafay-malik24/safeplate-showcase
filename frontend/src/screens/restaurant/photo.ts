/**
 * Photo sources for place cards and the Restaurant hero (data/photos.ts placePhoto): the cuisine group's illustrative
 * dish, a neutral room shot after a fail or closure, or null for the designed tile. Shared by Search, Chain comparison
 * and Restaurant.
 */
import { placePhoto } from "../../data";

/** a card's photo, or null for the designed tile */
export const cardPhoto = placePhoto;
/** the Restaurant hero: the same picture as the card (never the place itself; captioned "Illustrative photo") */
export const heroPhoto = placePhoto;
