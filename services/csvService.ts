import Papa from 'papaparse';

const formatDateToCustom = (timestamp: any): string => {
  if (!timestamp) return '';
  const d = new Date(isNaN(timestamp) ? timestamp : Number(timestamp));
  if (isNaN(d.getTime())) return String(timestamp);

  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}.${month}.${year}`;
};

export const exportToCSV = (data: any[], filename: string) => {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('No records available to export.');
  }

  // Pre-process: Format dates to dd.mm.yyyy and stringify nested arrays
  const processedData = data.map((item) => {
    const newItem = { ...item };

    const dateFields = [
      'SO DATE', 'INV DATE', 'DEL DATE', 'LR Date',
      'createdAt', 'updatedAt',
      'so_date', 'inv_date', 'del_date', 'lr_date',
      'created_at', 'updated_at',
    ];
    dateFields.forEach((field) => {
      if (newItem[field]) {
        newItem[field] = formatDateToCustom(newItem[field]);
      }
    });

    if (newItem.attachments && Array.isArray(newItem.attachments)) {
      newItem.attachments = JSON.stringify(newItem.attachments);
    }

    return newItem;
  });

  const csv = Papa.unparse(processedData);
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(url), 100);
};

export const parseCSV = (file: File, hasHeader: boolean = true): Promise<any[]> => {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: hasHeader,
      dynamicTyping: false,
      skipEmptyLines: 'greedy',
      transformHeader: (header: string) => header.replace(/^\uFEFF/, '').trim(),
      complete: (results: Papa.ParseResult<any>) => {
        if (!results.data || !Array.isArray(results.data)) {
          reject(new Error('Could not read rows from this CSV file.'));
          return;
        }
        const fatalErrors = (results.errors || []).filter(
          (err) => err.type === 'Quotes' || err.type === 'Delimiter'
        );
        if (fatalErrors.length > 0 && results.data.length === 0) {
          const first = fatalErrors[0];
          const rowInfo = typeof first.row === 'number' ? ` (row ${first.row + 1})` : '';
          reject(new Error(`Malformed CSV${rowInfo}: ${first.message}`));
          return;
        }
        resolve(results.data);
      },
      error: (error: Error) => reject(error),
    });
  });
};
