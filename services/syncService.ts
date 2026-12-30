import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabase: SupabaseClient | null = null;

const SYNC_CONFIG_KEY = 'order_tracker_supabase_config';

interface SyncConfig {
  url: string;
  publishableKey: string;
}

export const getSyncConfig = (): SyncConfig | null => {
  const data = localStorage.getItem(SYNC_CONFIG_KEY);
  return data ? JSON.parse(data) : null;
};

export const saveSyncConfig = (config: SyncConfig) => {
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  supabase = createClient(config.url, config.publishableKey);
};

export const initSupabase = () => {
  const config = getSyncConfig();
  if (config && !supabase) {
    try {
      supabase = createClient(config.url, config.publishableKey);
    } catch (e) {
      console.error("Supabase Init Failed", e);
      return null;
    }
  }
  return supabase;
};

export const clearSupabaseData = async () => {
  const client = initSupabase();
  if (!client) throw new Error("Supabase not configured.");

  const { error } = await client.from('orders').delete().gt('id', 0);
  if (error) throw error;
};

/**
 * Inserts monthly Order CSV rows directly into Supabase without UUID matching.
 */
export const importCsvToSupabase = async (data: any[]) => {
  const client = initSupabase();
  if (!client) throw new Error("Cloud Datastore not configured.");

  const nowIso = new Date().toISOString();

  const parseToIsoDate = (val: any) => {
    if (val === null || val === undefined) return null;
    const raw = typeof val === 'string' ? val.trim() : val;
    if (raw === '' || raw === '.') return null;
    let d: Date;
    if (typeof raw === 'string') {
      if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(raw)) {
        const [day, month, year] = raw.split('.').map(Number);
        d = new Date(year, month - 1, day, 12, 0, 0);
      } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw)) {
        const [month, day, year] = raw.split('/').map(Number);
        d = new Date(year, month - 1, day, 12, 0, 0);
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        d = new Date(`${raw}T12:00:00`);
      } else {
        d = new Date(isNaN(Number(raw)) ? raw : Number(raw));
      }
    } else {
      d = new Date(Number(raw));
    }
    if (isNaN(d.getTime())) return null;
    return d.toISOString().split('T')[0];
  };

  const parseToIsoTimestamp = (val: any) => {
    const isoDate = parseToIsoDate(val);
    return isoDate ? new Date(`${isoDate}T12:00:00`).toISOString() : null;
  };

  const clean = (val: any) => {
    const s = val === null || val === undefined ? '' : String(val).trim();
    return s === '.' ? '' : s;
  };

  const payload = data.map(o => {
    const shipToName = clean(o['Ship to Party Name'] || o.shipToPartyName || o.ship_to_party_name);
    const shipToDest = clean(o['Ship to Party Destination'] || o.shipToPartyDestination || o.ship_to_party_destination);
    const shipToCode = clean(o['Ship To Party'] || o.shipToParty || o.ship_to_party);
    const customerCode = clean(o.CUSTOMER || o.customer);

    return {
      plant: clean(o.Plant || o.plant),
      invoice_number: clean(o['Invoice Number'] || o.invoiceNumber || o.invoice_number),
      inv_date: parseToIsoDate(o['INV DATE'] || o.invDate || o.inv_date),
      reason_for_rejection: clean(o['Reason for rejection'] || o.reasonForRejection || o.reason_for_rejection),
      sales_order: clean(o['SALES ORDER'] || o.salesOrder || o.sales_order || o.orderNo),
      so_date: parseToIsoDate(o['SO DATE'] || o.soDate || o.so_date || o.orderDate),
      customer: customerCode,
      customer_name: shipToName || clean(o['Customer Name'] || o.customerName || o.customer_name) || shipToCode || customerCode,
      customer_city: shipToDest || clean(o['Customer City'] || o.customerCity || o.customer_city),
      material: clean(o.MATERIAL || o.material),
      material_description: clean(o['Material Description'] || o.materialDescription || o.material_description),
      item_qty: Number(o['ITEM QTY'] || o.itemQty || o.item_qty || o.qty || 0) || 0,
      delivery: clean(o.DELIVERY || o.delivery),
      del_date: parseToIsoDate(o['DEL DATE'] || o.delDate || o.del_date),
      del_qty: Number(o['DEL QTY'] || o.delQty || o.del_qty || 0) || 0,
      ship_to_party: shipToCode,
      ship_to_party_name: shipToName,
      ship_to_party_destination: shipToDest,
      payer: clean(o.Payer || o.payer),
      value_part_ordered: Number(o['Value of Part ordered'] || o.valuePartOrdered || o.value_part_ordered || 0) || 0,
      order_type: clean(o['Order type'] || o.orderType || o.order_type),
      gc_lr_no: clean(o['GC L/R No'] || o.gcLrNo || o.gc_lr_no || o.lrNo),
      lr_date: parseToIsoDate(o['LR Date'] || o.lrDate || o.lr_date),
      road_permit: clean(o['Road Permit'] || o.roadPermit || o.road_permit),
      truck_no: clean(o['Truck No'] || o.truckNo || o.truck_no || o.vehicleNo),
      status: clean(o.status) || 'Pending',
      note: o.note ? String(o.note) : '',
      attachments: (() => {
        if (Array.isArray(o.attachments)) return o.attachments;
        if (typeof o.attachments === 'string' && o.attachments.startsWith('[')) {
          try { return JSON.parse(o.attachments); } catch { return []; }
        }
        return [];
      })(),
      created_at: parseToIsoTimestamp(o.createdAt || o.created_at) || nowIso,
      updated_at: nowIso
    };
  });

  if (payload.length === 0) return 0;

  const { error } = await client.from('orders').insert(payload);
  if (error) throw new Error(error.message);
  return payload.length;
};
