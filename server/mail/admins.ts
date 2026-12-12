// Emails to the admins: feedback, official and table-type requests.

const FEEDBACK_KIND_HU = { bug: 'Hiba', idea: 'Ötlet', other: 'Egyéb' } as const;

/** New feedback, to the admins (in Hungarian: the club's language). */
export function feedbackMailText(
  f: { kind: keyof typeof FEEDBACK_KIND_HU; text: string; page?: string; device?: string; images: number },
  from: { name: string; email: string },
  link: string,
): { subject: string; text: string } {
  const first = f.text.split('\n')[0].slice(0, 60);
  return {
    subject: `MACSOK Play visszajelzés (${FEEDBACK_KIND_HU[f.kind]}): ${first}`,
    text: [
      `${from.name} <${from.email}> visszajelzést küldött.`,
      '',
      `Típus: ${FEEDBACK_KIND_HU[f.kind]}`,
      f.page ? `Oldal: ${f.page}` : '',
      f.images ? `Képek: ${f.images} db (az admin oldalon láthatók)` : '',
      f.device ? `Eszköz: ${f.device}` : '',
      '',
      f.text,
      '',
      `Megnyitás: ${link}`,
      'Erre a levélre válaszolva a beküldőnek írsz.',
    ]
      .filter((l, i, a) => l !== '' || a[i - 1] !== '')
      .join('\n'),
  };
}

/** A local admin asks for the official approval: to the admins, in Hungarian (the club's language). */
export function officialRequestMailText(
  l: { name: string; address: string; tables: number; note?: string },
  from: { name: string; email: string },
  link: string,
): { subject: string; text: string } {
  return {
    subject: `MACSOK Play: hivatalos jóváhagyást kér – ${l.name}`,
    text: [
      `${from.name} <${from.email}> hivatalos jóváhagyást kér a helyszínére.`,
      '',
      `Helyszín: ${l.name}`,
      `Cím: ${l.address}`,
      `Asztalok: ${l.tables}`,
      ...(l.note ? ['', l.note] : []),
      '',
      `Jóváhagyás vagy elutasítás az Admin oldalon: ${link}`,
      'Erre a levélre válaszolva a kérőnek írsz.',
    ].join('\n'),
  };
}

/** A local admin asks for a new table type: to the admins, in Hungarian. */
export function tableTypeRequestMailText(
  r: { label: string; location: string; note?: string },
  from: { name: string; email: string },
  link: string,
): { subject: string; text: string } {
  return {
    subject: `MACSOK Play: új asztaltípus kérése – ${r.label}`,
    text: [
      `${from.name} <${from.email}> új asztaltípust kér a katalógusba.`,
      '',
      `Típus: ${r.label}`,
      `Helyszín: ${r.location}`,
      ...(r.note ? ['', r.note] : []),
      '',
      `Jóváhagyás vagy elutasítás az Admin oldalon: ${link}`,
      'Erre a levélre válaszolva a kérőnek írsz.',
    ].join('\n'),
  };
}
