// Pictures and feedback.
import { describe, expect, it } from 'vitest';
import type { AdminFeedbackView, AdminUserView, LocationSummary, LocationView, MeRes } from '../../../shared/api';
import { makeJpeg, toBase64 } from '../../../shared/test/jpeg';
import { setup } from './setup';

describe('API: pictures', () => {
  it('pictures: profile pictures, photos of a location and its tables', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    const anna = await s.player('anna');
    const anon = s.client();
    type Res = { location: LocationView & { tables: Array<{ id: string; photos?: string[] }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tableId = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables[0].id;
    const jpeg = toBase64(makeJpeg());

    // A profile picture: for logged-in users only, without the camera's metadata.
    expect((await anna<{ error: string }>('POST', '/api/me/avatar', { data: 'bm90IGEganBlZw==' })).json.error).toBe('err_bad_image');
    const avatarId = (await anna<MeRes>('POST', '/api/me/avatar', { data: jpeg })).json.user!.avatarId!;
    expect(avatarId).toBeTruthy();
    const img = await bar<Uint8Array>('GET', `/api/img/${avatarId}`);
    expect(img.status).toBe(200);
    expect(Buffer.from(img.json).toString('latin1')).not.toContain('GPS');
    // Never taken for a page, whatever the bytes hide.
    expect(img.headers.get('content-type')).toBe('image/jpeg');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
    expect(img.headers.get('content-security-policy')).toContain('sandbox');
    expect((await anna('GET', '/api/me')).headers.get('x-content-type-options')).toBe('nosniff');
    expect((await anon('GET', `/api/img/${avatarId}`)).status).toBe(404);
    // A new one replaces it; the old one is gone.
    const second = (await anna<MeRes>('POST', '/api/me/avatar', { data: jpeg })).json.user!.avatarId!;
    expect((await bar('GET', `/api/img/${avatarId}`)).status).toBe(404);
    expect((await anna<MeRes>('DELETE', '/api/me/avatar')).json.user!.avatarId).toBeUndefined();
    expect((await bar('GET', `/api/img/${second}`)).status).toBe(404);
    // An admin takes down an unfitting one; others may not.
    const third = (await anna<MeRes>('POST', '/api/me/avatar', { data: jpeg })).json.user!.avatarId!;
    const annaId = (await anna<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await bar('DELETE', `/api/admin/users/${annaId}/avatar`)).status).toBe(403);
    expect((await boss<AdminUserView[]>('GET', '/api/admin/users?q=anna')).json[0].avatarId).toBe(third);
    expect((await boss<AdminUserView>('DELETE', `/api/admin/users/${annaId}/avatar`)).json.avatarId).toBeUndefined();
    expect((await anna<MeRes>('GET', '/api/me')).json.user!.avatarId).toBeUndefined();
    expect((await bar('GET', `/api/img/${third}`)).status).toBe(404);

    // Photos: the bar and the admins add them, players do not.
    expect((await anna('POST', `/api/locations/${id}/photos`, { data: jpeg })).status).toBe(403);
    await bar('POST', `/api/locations/${id}/photos`, { data: jpeg });
    const added = (await boss<Res>('POST', `/api/locations/${id}/photos`, { data: jpeg, tableId })).json.location;
    const [photo] = added.photos;
    const tablePhoto = added.tables[0].photos![0];
    // Logged-in users see them; visitors only learn that there are some.
    const seen = (await anna<Res>('GET', `/api/locations/${id}`)).json.location;
    expect(seen).toMatchObject({ photos: [photo], photosHidden: false, tables: [{ photos: [tablePhoto] }] });
    expect((await anna<LocationSummary[]>('GET', '/api/locations')).json[0].cover).toBe(photo);
    const hidden = (await anon<Res>('GET', `/api/locations/${id}`)).json.location;
    expect(hidden).toMatchObject({ photos: [], photosHidden: true });
    expect(hidden.tables[0].photos).toBeUndefined();
    expect((await anon('GET', `/api/img/${tablePhoto}`)).status).toBe(404);
    // Shown to everyone when the location allows it.
    expect((await anna('PATCH', `/api/locations/${id}/photos`, { photosPublic: true })).status).toBe(403);
    await bar('PATCH', `/api/locations/${id}/photos`, { photosPublic: true });
    expect((await anon<Res>('GET', `/api/locations/${id}`)).json.location.photos).toEqual([photo]);
    expect((await anon('GET', `/api/img/${tablePhoto}`)).status).toBe(200);
    // …but not once the location is hidden.
    await boss('PATCH', `/api/admin/locations/${id}`, { public: false });
    expect((await anon('GET', `/api/img/${photo}`)).status).toBe(404);
    expect((await anna('GET', `/api/img/${photo}`)).status).toBe(404);
    expect((await bar('GET', `/api/img/${photo}`)).status).toBe(200);
    await boss('PATCH', `/api/admin/locations/${id}`, { public: true });

    // A cover first; at most MAX_TABLE_PHOTOS per table; removing deletes the picture.
    const more = (await bar<Res>('POST', `/api/locations/${id}/photos`, { data: jpeg })).json.location.photos;
    expect((await bar<Res>('PATCH', `/api/locations/${id}/photos`, { cover: more[1] })).json.location.photos).toEqual([more[1], more[0]]);
    for (let i = 1; i < 4; i++) await bar('POST', `/api/locations/${id}/photos`, { data: jpeg, tableId });
    expect((await bar<{ error: string }>('POST', `/api/locations/${id}/photos`, { data: jpeg, tableId })).json.error).toBe(
      'err_too_many_photos',
    );
    const after = (await bar<Res>('DELETE', `/api/locations/${id}/photos/${tablePhoto}`)).json.location;
    expect(after.tables[0].photos).toHaveLength(3);
    expect((await anna('GET', `/api/img/${tablePhoto}`)).status).toBe(404);
  });

  it('feedback: logged-in users send it with pictures, only the admins see it; it goes with the account and after 2 years', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const bela = await s.player('bela');
    const anon = s.client();
    const jpeg = toBase64(makeJpeg());
    type Err = { error: string };

    expect((await anon('POST', '/api/feedback', { kind: 'bug', text: 'nem megy' })).status).toBe(401);
    expect((await anna<Err>('POST', '/api/feedback', { kind: 'bug', text: 'x' })).json.error).toBe('err_feedback_text');
    expect((await anna<Err>('POST', '/api/feedback', { kind: 'bug', text: 'y'.repeat(2001) })).json.error).toBe('err_feedback_text');
    expect((await anna<Err>('POST', '/api/feedback', { text: 'sok kép', images: [jpeg, jpeg, jpeg, jpeg] })).json.error).toBe('err_bad_image');
    expect((await anna<Err>('POST', '/api/feedback', { text: 'rossz kép', images: ['bm90IGEganBlZw=='] })).json.error).toBe('err_bad_image');
    const sent = await anna('POST', '/api/feedback', { kind: 'bug', text: '  A foglalás gomb nem megy  ', images: [jpeg, jpeg], page: '/t/abc', device: 'Test/1.0 · 390×844' });
    expect(sent.status).toBe(200);
    // The admins get it by email, a reply goes to the sender.
    const mail = s.mails.at(-1)!;
    expect(mail).toMatchObject({ to: 'boss@x.hu', replyTo: 'anna@x.hu' });
    expect(mail.subject).toContain('Hiba');
    expect(mail.text).toContain('A foglalás gomb nem megy');
    expect(mail.text).toContain('Képek: 2 db');
    expect(mail.text).toContain('https://play.test/#/admin/feedback');
    s.tick(1000);
    await anna('POST', '/api/feedback', { kind: 'nonsense', text: 'Jó lenne sötét mód' });

    // Only the admins list it, with who sent it; the pictures: the admins and the sender.
    expect((await anna('GET', '/api/admin/feedback')).status).toBe(403);
    const list = (await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json;
    expect(list.map((f) => [f.kind, f.text])).toEqual([
      ['other', 'Jó lenne sötét mód'],
      ['bug', 'A foglalás gomb nem megy'],
    ]);
    const bug = list[1];
    expect(bug).toMatchObject({ page: '/t/abc', device: 'Test/1.0 · 390×844', user: { name: 'anna', email: 'anna@x.hu' } });
    expect(bug.imageIds).toHaveLength(2);
    expect((await boss('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(200);
    expect((await anna('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(200);
    expect((await bela('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(404);
    expect((await anon('GET', `/api/img/${bug.imageIds[0]}`)).status).toBe(404);

    // Done and open again; deleted with its pictures.
    expect((await anna('PATCH', `/api/admin/feedback/${bug.id}`, { done: true })).status).toBe(403);
    await boss('PATCH', `/api/admin/feedback/${bug.id}`, { done: true });
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json[1].doneAt).toBeTruthy();
    await boss('PATCH', `/api/admin/feedback/${bug.id}`, { done: false });
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json[1].doneAt).toBeUndefined();
    expect((await anna('DELETE', `/api/admin/feedback/${bug.id}`)).status).toBe(403);
    await boss('DELETE', `/api/admin/feedback/${bug.id}`);
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json).toHaveLength(1);
    expect(await s.storage.getImage(bug.imageIds[0])).toBeNull();

    // In the user's export; a day's limit.
    const exp = (await anna<{ feedback: Array<{ text: string }> }>('GET', '/api/me/export')).json;
    expect(exp.feedback.map((f) => f.text)).toEqual(['Jó lenne sötét mód']);
    for (let i = 0; i < 10; i++) await bela('POST', '/api/feedback', { text: `ötlet ${i}` });
    expect((await bela<Err>('POST', '/api/feedback', { text: 'még egy' })).json.error).toBe('err_too_many_feedback');
    s.tick(24 * 3600_000 + 1);
    expect((await bela('POST', '/api/feedback', { text: 'másnap' })).status).toBe(200);

    // Deleting the account takes it along, pictures too.
    s.tick(1000);
    await bela('POST', '/api/feedback', { text: 'képpel', images: [jpeg] });
    const belaImg = (await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json[0].imageIds[0];
    await bela('DELETE', '/api/me', { password: 'jelszo123' });
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json.every((f) => f.user?.name !== 'bela')).toBe(true);
    expect(await s.storage.getImage(belaImg)).toBeNull();

    // After the retention period it goes.
    s.tick(731 * 24 * 3600_000);
    await anon('GET', '/api/cron?key=cron-secret-cron-secret');
    expect((await boss<AdminFeedbackView[]>('GET', '/api/admin/feedback')).json).toEqual([]);
  });
});
