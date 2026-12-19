/* 404 page: static content is already rendered in the HTML; this only boots the
   shared header/footer shell. */
import { bootPage } from './common.js';

bootPage('').catch((err) => console.error(err));
