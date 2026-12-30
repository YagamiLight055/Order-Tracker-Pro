import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { db, Order } from '../db';
import { useLiveQuery } from 'dexie-react-hooks';
import { StorageMode } from '../types';
import { getOrders, deleteOrder } from '../services/orderService';
import { initSupabase } from '../services/syncService';
import { exportToCSV } from '../services/csvService';

interface Props {
  mode: StorageMode;
  onEdit: (id: number) => void;
}

const STATUS_OPTIONS = ['Pending', 'Processing', 'Ready', 'Shipped', 'Delivered', 'Cancelled'];

const getStatusBadgeStyle = (status: string) => {
  switch (status) {
    case 'Pending':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Processing':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'Ready':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Shipped':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'Delivered':
      return 'bg-green-100 text-green-800 border-green-300';
    case 'Cancelled':
      return 'bg-red-50 text-red-700 border-red-200';
    default:
      return 'bg-gray-50 text-gray-700 border-gray-200';
  }
};

const toExcelColLetter = (index: number): string => {
  let col = '';
  let n = index;
  while (n >= 0) {
    col = String.fromCharCode((n % 26) + 65) + col;
    n = Math.floor(n / 26) - 1;
  }
  return col;
};

const formatDateCell = (ts: number | undefined | null): string => {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

const formatNumberCell = (val: number | string | undefined | null): string => {
  if (val === undefined || val === null || val === '') return '';
  const num = Number(val);
  if (isNaN(num)) return String(val);
  return num.toLocaleString('en-IN');
};

const getPartyName = (o: Order) =>
  String(o['Ship to Party Name'] || o.customerName || o['Ship To Party'] || '').trim();
const getPartyCode = (o: Order) =>
  String(o['Ship To Party'] ?? '').trim();
const getDestination = (o: Order) =>
  String(o['Ship to Party Destination'] || o.customerCity || '').trim();

interface SheetColumn {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  essential?: boolean;
  type?: 'text' | 'number' | 'date' | 'status' | 'attachments';
  getValue: (o: Order) => string | number;
  getSortValue?: (o: Order) => string | number;
}

const SHEET_COLUMNS: SheetColumn[] = [
  {
    key: 'shipToPartyName',
    label: 'Ship to Party Name',
    width: 210,
    essential: true,
    type: 'text',
    getValue: (o) => getPartyName(o),
  },
  {
    key: 'shipToParty',
    label: 'Ship To Party',
    width: 120,
    essential: true,
    type: 'text',
    getValue: (o) => getPartyCode(o),
  },
  {
    key: 'destination',
    label: 'Destination',
    width: 140,
    essential: true,
    type: 'text',
    getValue: (o) => getDestination(o),
  },
  {
    key: 'status',
    label: 'Status',
    width: 112,
    align: 'center',
    essential: true,
    type: 'status',
    getValue: (o) => String(o.status ?? ''),
  },
  {
    key: 'salesOrder',
    label: 'SALES ORDER',
    width: 130,
    essential: true,
    type: 'text',
    getValue: (o) => String(o['SALES ORDER'] ?? ''),
  },
  {
    key: 'soDate',
    label: 'SO DATE',
    width: 105,
    align: 'center',
    essential: true,
    type: 'date',
    getValue: (o) => formatDateCell(o['SO DATE']),
    getSortValue: (o) => Number(o['SO DATE']) || 0,
  },
  {
    key: 'material',
    label: 'MATERIAL',
    width: 145,
    essential: true,
    type: 'text',
    getValue: (o) => String(o['MATERIAL'] ?? ''),
  },
  {
    key: 'materialDesc',
    label: 'Material Description',
    width: 220,
    type: 'text',
    getValue: (o) => String(o['Material Description'] ?? ''),
  },
  {
    key: 'itemQty',
    label: 'ITEM QTY',
    width: 96,
    align: 'right',
    essential: true,
    type: 'number',
    getValue: (o) => Number(o['ITEM QTY']) || 0,
    getSortValue: (o) => Number(o['ITEM QTY']) || 0,
  },
  {
    key: 'invoiceNo',
    label: 'Invoice Number',
    width: 130,
    essential: true,
    type: 'text',
    getValue: (o) => String(o['Invoice Number'] ?? ''),
  },
  {
    key: 'invDate',
    label: 'INV DATE',
    width: 105,
    align: 'center',
    type: 'date',
    getValue: (o) => formatDateCell(o['INV DATE']),
    getSortValue: (o) => Number(o['INV DATE']) || 0,
  },
  {
    key: 'plant',
    label: 'Plant',
    width: 90,
    align: 'center',
    type: 'text',
    getValue: (o) => String(o['Plant'] ?? ''),
  },
  {
    key: 'delivery',
    label: 'DELIVERY',
    width: 120,
    type: 'text',
    getValue: (o) => String(o['DELIVERY'] ?? ''),
  },
  {
    key: 'delDate',
    label: 'DEL DATE',
    width: 105,
    align: 'center',
    type: 'date',
    getValue: (o) => formatDateCell(o['DEL DATE']),
    getSortValue: (o) => Number(o['DEL DATE']) || 0,
  },
  {
    key: 'delQty',
    label: 'DEL QTY',
    width: 96,
    align: 'right',
    type: 'number',
    getValue: (o) => (o['DEL QTY'] !== undefined && o['DEL QTY'] !== null ? Number(o['DEL QTY']) : ''),
    getSortValue: (o) => Number(o['DEL QTY']) || 0,
  },
  {
    key: 'orderType',
    label: 'Order type',
    width: 105,
    align: 'center',
    type: 'text',
    getValue: (o) => String(o['Order type'] ?? ''),
  },
  {
    key: 'valueOrdered',
    label: 'Value Ordered',
    width: 130,
    align: 'right',
    type: 'number',
    getValue: (o) =>
      o['Value of Part ordered'] !== undefined && o['Value of Part ordered'] !== null
        ? Number(o['Value of Part ordered'])
        : '',
    getSortValue: (o) => Number(o['Value of Part ordered']) || 0,
  },
  {
    key: 'lrNo',
    label: 'GC L/R No',
    width: 130,
    essential: true,
    type: 'text',
    getValue: (o) => String(o['GC L/R No'] ?? ''),
  },
  {
    key: 'lrDate',
    label: 'LR Date',
    width: 105,
    align: 'center',
    type: 'date',
    getValue: (o) => formatDateCell(o['LR Date']),
    getSortValue: (o) => Number(o['LR Date']) || 0,
  },
  {
    key: 'roadPermit',
    label: 'Road Permit',
    width: 125,
    type: 'text',
    getValue: (o) => String(o['Road Permit'] ?? ''),
  },
  {
    key: 'truckNo',
    label: 'Truck No',
    width: 130,
    essential: true,
    type: 'text',
    getValue: (o) => String(o['Truck No'] ?? ''),
  },
  {
    key: 'note',
    label: 'Note',
    width: 190,
    essential: true,
    type: 'text',
    getValue: (o) => String(o.note ?? ''),
  },
  {
    key: 'attachments',
    label: 'Proof',
    width: 82,
    align: 'center',
    essential: true,
    type: 'attachments',
    getValue: (o) => (o.attachments && o.attachments.length > 0 ? o.attachments.length : ''),
    getSortValue: (o) => (o.attachments ? o.attachments.length : 0),
  },
];

const OrdersList: React.FC<Props> = ({ mode, onEdit }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCity, setFilterCity] = useState('');
  const [filterCustomer, setFilterCustomer] = useState('');
  const [filterMaterial, setFilterMaterial] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isFilterExpanded, setIsFilterExpanded] = useState(false);

  const [showAllColumns, setShowAllColumns] = useState(true);
  const [sortConfig, setSortConfig] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'soDate',
    dir: 'desc',
  });
  const [activeCell, setActiveCell] = useState<{ row: number; col: number } | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [onlineOrders, setOnlineOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRealtimeActive, setIsRealtimeActive] = useState(false);
  const [galleryState, setGalleryState] = useState<{ images: string[]; index: number } | null>(null);

  const localOrders = useLiveQuery(async () => {
    const all = await db.orders.toArray();
    return all.sort((a, b) => (b['SO DATE'] || 0) - (a['SO DATE'] || 0));
  });

  const fetchOnline = useCallback(async () => {
    if (mode !== StorageMode.ONLINE) return;
    setIsLoading(true);
    try {
      const ordersData = await getOrders(StorageMode.ONLINE);
      setOnlineOrders(ordersData);
    } catch (err: any) {
      console.error('Fetch Online Error:', err);
      setInlineError(err?.message || 'Failed to load remote orders.');
    } finally {
      setIsLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    if (mode === StorageMode.ONLINE) {
      fetchOnline();
      const supabase = initSupabase();
      if (!supabase) return;

      const channel = supabase
        .channel('public:orders_list_realtime_final_v101')
        .on('postgres_changes' as any, { event: '*', table: 'orders', schema: 'public' }, () => fetchOnline())
        .subscribe((status) => {
          setIsRealtimeActive(status === 'SUBSCRIBED');
        });

      return () => {
        supabase.removeChannel(channel);
        setIsRealtimeActive(false);
      };
    } else {
      setOnlineOrders([]);
      setIsRealtimeActive(false);
    }
  }, [mode, fetchOnline]);

  useEffect(() => {
    if (!inlineError) return;
    const t = setTimeout(() => setInlineError(null), 5000);
    return () => clearTimeout(t);
  }, [inlineError]);

  const activeOrders = mode === StorageMode.OFFLINE ? (localOrders || []) : onlineOrders;

  const visibleColumns = useMemo(
    () => (showAllColumns ? SHEET_COLUMNS : SHEET_COLUMNS.filter((c) => c.essential)),
    [showAllColumns]
  );

  const cities = useMemo(
    () => Array.from(new Set(activeOrders.map(getDestination).filter(Boolean))).sort() as string[],
    [activeOrders]
  );
  const customers = useMemo(
    () => Array.from(new Set(activeOrders.map(getPartyName).filter(Boolean))).sort() as string[],
    [activeOrders]
  );
  const materials = useMemo(
    () =>
      Array.from(
        new Set(activeOrders.map((o) => String(o['MATERIAL'] ?? '').trim()).filter(Boolean))
      ).sort() as string[],
    [activeOrders]
  );

  const filteredAndSortedOrders = useMemo(() => {
    const searchStr = searchTerm.toLowerCase().trim();
    const start = startDate ? new Date(startDate).setHours(0, 0, 0, 0) : null;
    const end = endDate ? new Date(endDate).setHours(23, 59, 59, 999) : null;

    const filtered = activeOrders.filter((o) => {
      const partyName = getPartyName(o);
      const partyCode = getPartyCode(o);
      const destination = getDestination(o);
      const mat = String(o['MATERIAL'] ?? '');
      const matDesc = String(o['Material Description'] ?? '');
      const lrNo = String(o['GC L/R No'] ?? '');
      const truckNo = String(o['Truck No'] ?? '');
      const salesOrder = String(o['SALES ORDER'] ?? '');
      const invoiceNo = String(o['Invoice Number'] ?? '');
      const plant = String(o['Plant'] ?? '');
      const note = String(o.note ?? '');

      const matchesSearch =
        !searchStr ||
        partyName.toLowerCase().includes(searchStr) ||
        partyCode.toLowerCase().includes(searchStr) ||
        destination.toLowerCase().includes(searchStr) ||
        mat.toLowerCase().includes(searchStr) ||
        matDesc.toLowerCase().includes(searchStr) ||
        lrNo.toLowerCase().includes(searchStr) ||
        truckNo.toLowerCase().includes(searchStr) ||
        salesOrder.toLowerCase().includes(searchStr) ||
        invoiceNo.toLowerCase().includes(searchStr) ||
        plant.toLowerCase().includes(searchStr) ||
        note.toLowerCase().includes(searchStr);

      const matchesCity = !filterCity || destination === filterCity;
      const matchesCustomer = !filterCustomer || partyName === filterCustomer;
      const matchesMaterial = !filterMaterial || mat.trim() === filterMaterial;
      const matchesStatus = !filterStatus || o.status === filterStatus;

      const soDateVal = o['SO DATE'] ? new Date(o['SO DATE']).setHours(0, 0, 0, 0) : NaN;
      const matchesStart = !start || (!isNaN(soDateVal) && soDateVal >= start);
      const matchesEnd = !end || (!isNaN(soDateVal) && soDateVal <= end);

      return (
        matchesSearch &&
        matchesCity &&
        matchesCustomer &&
        matchesMaterial &&
        matchesStatus &&
        matchesStart &&
        matchesEnd
      );
    });

    const col = SHEET_COLUMNS.find((c) => c.key === sortConfig.key);
    if (!col) return filtered;

    return [...filtered].sort((a, b) => {
      const av = col.getSortValue ? col.getSortValue(a) : col.getValue(a);
      const bv = col.getSortValue ? col.getSortValue(b) : col.getValue(b);

      if (typeof av === 'number' && typeof bv === 'number') {
        return sortConfig.dir === 'asc' ? av - bv : bv - av;
      }
      const as = String(av ?? '').toLowerCase();
      const bs = String(bv ?? '').toLowerCase();
      if (as < bs) return sortConfig.dir === 'asc' ? -1 : 1;
      if (as > bs) return sortConfig.dir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [
    activeOrders,
    searchTerm,
    filterCity,
    filterCustomer,
    filterMaterial,
    filterStatus,
    startDate,
    endDate,
    sortConfig,
  ]);

  const totals = useMemo(() => {
    return filteredAndSortedOrders.reduce(
      (acc, o) => {
        acc.itemQty += Number(o['ITEM QTY']) || 0;
        acc.delQty += Number(o['DEL QTY']) || 0;
        acc.value += Number(o['Value of Part ordered']) || 0;
        return acc;
      },
      { itemQty: 0, delQty: 0, value: 0 }
    );
  }, [filteredAndSortedOrders]);

  const hasActiveFilters = Boolean(
    filterCity || filterCustomer || filterMaterial || filterStatus || startDate || endDate
  );

  const clearFilters = () => {
    setFilterCity('');
    setFilterCustomer('');
    setFilterMaterial('');
    setFilterStatus('');
    setStartDate('');
    setEndDate('');
    setSearchTerm('');
  };

  const handleSort = (colKey: string) => {
    setSortConfig((prev) =>
      prev.key === colKey
        ? { key: colKey, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key: colKey, dir: 'asc' }
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleteTarget.id === undefined) return;
    setIsDeleting(true);
    try {
      await deleteOrder(mode, deleteTarget.id);
      if (mode === StorageMode.ONLINE) await fetchOnline();
      setDeleteTarget(null);
      setActiveCell(null);
    } catch (err: any) {
      setInlineError('Delete failed: ' + (err?.message || 'Unknown error'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportSheet = () => {
    if (filteredAndSortedOrders.length === 0) {
      setInlineError('No rows available to export.');
      return;
    }
    const rows = filteredAndSortedOrders.map((o) => ({
      'Ship to Party Name': getPartyName(o),
      'Ship To Party': getPartyCode(o),
      'Ship to Party Destination': getDestination(o),
      'Status': o.status || '',
      'SALES ORDER': o['SALES ORDER'] || '',
      'SO DATE': o['SO DATE'],
      'MATERIAL': o['MATERIAL'] || '',
      'Material Description': o['Material Description'] || '',
      'ITEM QTY': o['ITEM QTY'] ?? '',
      'Invoice Number': o['Invoice Number'] || '',
      'INV DATE': o['INV DATE'],
      'Plant': o['Plant'] || '',
      'DELIVERY': o['DELIVERY'] || '',
      'DEL DATE': o['DEL DATE'],
      'DEL QTY': o['DEL QTY'] ?? '',
      'Order type': o['Order type'] || '',
      'Value of Part ordered': o['Value of Part ordered'] ?? '',
      'GC L/R No': o['GC L/R No'] || '',
      'LR Date': o['LR Date'],
      'Road Permit': o['Road Permit'] || '',
      'Truck No': o['Truck No'] || '',
      'Note': o.note || '',
    }));
    const today = new Date().toISOString().slice(0, 10);
    exportToCSV(rows, `Order_History_Sheet_${today}.csv`);
  };

  // Clamp active cell if columns or rows shrink
  useEffect(() => {
    if (!activeCell) return;
    if (
      activeCell.row >= filteredAndSortedOrders.length ||
      activeCell.col >= visibleColumns.length
    ) {
      setActiveCell(null);
    }
  }, [filteredAndSortedOrders.length, visibleColumns.length, activeCell]);

  const activeCellInfo = useMemo(() => {
    if (!activeCell) return null;
    const rowOrder = filteredAndSortedOrders[activeCell.row];
    const colDef = visibleColumns[activeCell.col];
    if (!rowOrder || !colDef) return null;
    const coord = `${toExcelColLetter(activeCell.col)}${activeCell.row + 1}`;
    const rawVal = colDef.getValue(rowOrder);
    const displayVal =
      colDef.type === 'attachments'
        ? rowOrder.attachments && rowOrder.attachments.length > 0
          ? `${rowOrder.attachments.length} attachment${rowOrder.attachments.length === 1 ? '' : 's'}`
          : ''
        : String(rawVal ?? '');
    return { coord, label: colDef.label, value: displayVal, order: rowOrder };
  }, [activeCell, filteredAndSortedOrders, visibleColumns]);

  const handleCopyActiveValue = async () => {
    if (!activeCellInfo?.value) return;
    try {
      await navigator.clipboard.writeText(activeCellInfo.value);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 1600);
    } catch {
      setInlineError('Could not copy value.');
    }
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!activeCell || filteredAndSortedOrders.length === 0) return;
    const maxRow = filteredAndSortedOrders.length - 1;
    const maxCol = visibleColumns.length - 1;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveCell({ row: Math.min(maxRow, activeCell.row + 1), col: activeCell.col });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveCell({ row: Math.max(0, activeCell.row - 1), col: activeCell.col });
    } else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      setActiveCell({ row: activeCell.row, col: Math.min(maxCol, activeCell.col + 1) });
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      setActiveCell({ row: activeCell.row, col: Math.max(0, activeCell.col - 1) });
    } else if (e.key === 'Enter') {
      const order = filteredAndSortedOrders[activeCell.row];
      if (order?.id !== undefined) onEdit(order.id);
    }
  };

  return (
    <div className="space-y-3">
      {inlineError && (
        <div className="px-4 py-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center justify-between">
          <span>{inlineError}</span>
          <button onClick={() => setInlineError(null)} className="font-black ml-4">
            ×
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Search sheet (Ship to Party, SO, Material, Invoice, LR, Truck, Note)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white font-medium text-gray-900"
            />
          </div>

          <button
            onClick={() => setIsFilterExpanded(!isFilterExpanded)}
            className={`px-3 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider border flex items-center gap-1.5 transition-colors ${
              isFilterExpanded || hasActiveFilters
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
            </svg>
            Filters
            {hasActiveFilters && <span className="w-1.5 h-1.5 rounded-full bg-amber-300" />}
          </button>

          <button
            onClick={() => setShowAllColumns((v) => !v)}
            className={`px-3 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider border transition-colors ${
              showAllColumns
                ? 'bg-gray-100 text-gray-800 border-gray-300 hover:bg-gray-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
            }`}
            title="Switch between Key Dispatch Columns and All Columns"
          >
            {showAllColumns ? 'All Columns' : 'Key Columns'}
          </button>

          <button
            onClick={handleExportSheet}
            className="px-3 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider border border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700 transition-colors flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
            </svg>
            Export CSV
          </button>

          {mode === StorageMode.ONLINE && (
            <button
              onClick={fetchOnline}
              disabled={isLoading}
              className="p-2 bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 transition-colors disabled:opacity-50 border border-blue-200"
              title="Refresh from Cloud"
            >
              <svg
                className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
          )}
        </div>

        {isFilterExpanded && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-2 pt-3 border-t border-gray-100">
            <div className="flex flex-col">
              <label className="text-[9px] font-bold text-gray-500 uppercase mb-1">Ship to Party</label>
              <select
                value={filterCustomer}
                onChange={(e) => setFilterCustomer(e.target.value)}
                className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded text-[11px] font-medium outline-none focus:ring-1 focus:ring-emerald-600"
              >
                <option value="">All Parties</option>
                {customers.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col">
              <label className="text-[9px] font-bold text-gray-500 uppercase mb-1">Status</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded text-[11px] font-medium outline-none focus:ring-1 focus:ring-emerald-600"
              >
                <option value="">All Statuses</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col">
              <label className="text-[9px] font-bold text-gray-500 uppercase mb-1">Destination</label>
              <select
                value={filterCity}
                onChange={(e) => setFilterCity(e.target.value)}
                className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded text-[11px] font-medium outline-none focus:ring-1 focus:ring-emerald-600"
              >
                <option value="">All Destinations</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col">
              <label className="text-[9px] font-bold text-gray-500 uppercase mb-1">Material</label>
              <select
                value={filterMaterial}
                onChange={(e) => setFilterMaterial(e.target.value)}
                className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded text-[11px] font-medium outline-none focus:ring-1 focus:ring-emerald-600"
              >
                <option value="">All Materials</option>
                {materials.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col">
              <label className="text-[9px] font-bold text-gray-500 uppercase mb-1">SO Date From</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded text-[11px] font-medium outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>
            <div className="flex flex-col">
              <label className="text-[9px] font-bold text-gray-500 uppercase mb-1">SO Date To</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2 py-1.5 bg-gray-50 border border-gray-200 rounded text-[11px] font-medium outline-none focus:ring-1 focus:ring-emerald-600"
              />
            </div>
            <div className="flex flex-col justify-end">
              <button
                onClick={clearFilters}
                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-[11px] font-bold uppercase tracking-wider border border-gray-200 transition-colors"
              >
                Reset All
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Excel Workbook Shell */}
      <div
        className="bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden flex flex-col focus:outline-none"
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
      >
        {/* Excel Formula / Active Cell Bar */}
        <div className="flex items-center border-b border-gray-300 bg-[#f8f9fa] text-xs min-h-[34px]">
          <div className="w-[74px] px-2 py-1.5 font-mono font-bold text-gray-800 text-center border-r border-gray-300 bg-white flex-shrink-0 select-none">
            {activeCellInfo ? activeCellInfo.coord : 'A1'}
          </div>
          <div className="px-2.5 py-1.5 border-r border-gray-300 text-emerald-700 font-serif italic font-bold select-none flex-shrink-0">
            fx
          </div>
          <div className="flex-1 px-3 py-1.5 text-gray-800 truncate font-medium min-w-0">
            {activeCellInfo ? (
              <span>
                <span className="text-gray-400 font-semibold mr-2">[{activeCellInfo.label}]</span>
                {activeCellInfo.value || <span className="text-gray-300 italic">(empty)</span>}
              </span>
            ) : (
              <span className="text-gray-400 text-[11px]">
                Click any cell to inspect full value · Use arrow keys to move · Double-click a row to edit
              </span>
            )}
          </div>
          {activeCellInfo?.value && (
            <button
              onClick={handleCopyActiveValue}
              className="px-3 py-1.5 border-l border-gray-300 text-[10px] font-bold uppercase tracking-wider text-emerald-700 hover:bg-emerald-50 transition-colors flex-shrink-0"
            >
              {copiedNotice ? 'Copied' : 'Copy'}
            </button>
          )}
          {mode === StorageMode.ONLINE && (
            <div
              className={`px-2.5 py-1.5 border-l border-gray-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 flex-shrink-0 ${
                isRealtimeActive ? 'text-blue-700 bg-blue-50/60' : 'text-red-600 bg-red-50/60'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isRealtimeActive ? 'bg-blue-600 animate-pulse' : 'bg-red-500'
                }`}
              />
              {isRealtimeActive ? 'Live' : 'Offline'}
            </div>
          )}
        </div>

        {/* Spreadsheet Grid */}
        <div className="overflow-auto max-h-[65vh] relative">
          {isLoading && onlineOrders.length === 0 ? (
            <div className="py-20 text-center">
              <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-emerald-700 font-bold uppercase tracking-widest text-xs">Loading Sheet Data...</p>
            </div>
          ) : (
            <table className="border-collapse w-max min-w-full text-[12px] leading-tight">
              <thead className="sticky top-0 z-20 select-none">
                {/* Excel Column Letters Row */}
                <tr className="bg-[#f3f4f6]">
                  <th className="sticky left-0 z-30 w-[44px] min-w-[44px] h-[22px] bg-[#e5e7eb] border-r border-b border-gray-300 text-[10px] text-gray-500 font-semibold" />
                  {visibleColumns.map((col, colIdx) => {
                    const isColActive = activeCell?.col === colIdx;
                    return (
                      <th
                        key={`letter-${col.key}`}
                        style={{ minWidth: col.width, width: col.width }}
                        className={`h-[22px] border-r border-b border-gray-300 text-[10px] font-bold text-center transition-colors ${
                          isColActive
                            ? 'bg-emerald-100 text-emerald-800 border-b-emerald-600'
                            : 'bg-[#f3f4f6] text-gray-500'
                        }`}
                      >
                        {toExcelColLetter(colIdx)}
                      </th>
                    );
                  })}
                  <th className="sticky right-0 z-30 w-[76px] min-w-[76px] h-[22px] bg-[#f3f4f6] border-l border-b border-gray-300 text-[10px] font-bold text-gray-500 text-center">
                    {toExcelColLetter(visibleColumns.length)}
                  </th>
                </tr>

                {/* Column Titles Row */}
                <tr className="bg-[#f8f9fa]">
                  <th className="sticky left-0 z-30 w-[44px] min-w-[44px] px-1 py-2 bg-[#e5e7eb] border-r border-b-2 border-gray-300 text-[10px] font-bold text-gray-600 text-center">
                    #
                  </th>
                  {visibleColumns.map((col, colIdx) => {
                    const isSorted = sortConfig.key === col.key;
                    const isColActive = activeCell?.col === colIdx;
                    return (
                      <th
                        key={col.key}
                        onClick={() => handleSort(col.key)}
                        style={{ minWidth: col.width, width: col.width }}
                        className={`px-2.5 py-2 border-r border-b-2 border-gray-300 text-[11px] font-bold cursor-pointer hover:bg-emerald-50/70 transition-colors whitespace-nowrap ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                        } ${isColActive ? 'bg-emerald-50 text-emerald-900' : 'text-gray-700 bg-[#f8f9fa]'}`}
                        title={`Sort by ${col.label}`}
                      >
                        <div
                          className={`flex items-center gap-1 ${
                            col.align === 'right'
                              ? 'justify-end'
                              : col.align === 'center'
                              ? 'justify-center'
                              : 'justify-between'
                          }`}
                        >
                          <span className="truncate">{col.label}</span>
                          <span className={`text-[9px] ${isSorted ? 'text-emerald-700' : 'text-gray-300'}`}>
                            {isSorted ? (sortConfig.dir === 'asc' ? '▲' : '▼') : '⇅'}
                          </span>
                        </div>
                      </th>
                    );
                  })}
                  <th className="sticky right-0 z-30 w-[76px] min-w-[76px] px-2 py-2 bg-[#f8f9fa] border-l border-b-2 border-gray-300 text-[11px] font-bold text-gray-700 text-center">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredAndSortedOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleColumns.length + 2}
                      className="py-16 text-center text-gray-400 font-bold uppercase tracking-widest text-xs border-b border-gray-200"
                    >
                      No matching rows found
                    </td>
                  </tr>
                ) : (
                  filteredAndSortedOrders.map((order, rowIdx) => {
                    const isRowActive = activeCell?.row === rowIdx;
                    return (
                      <tr
                        key={order.id ?? `row-${rowIdx}`}
                        onDoubleClick={() => order.id !== undefined && onEdit(order.id)}
                        className={`${
                          rowIdx % 2 === 1 ? 'bg-[#fafbfc]' : 'bg-white'
                        } hover:bg-emerald-50/40 transition-colors`}
                      >
                        {/* Sticky Excel Row Number */}
                        <td
                          onClick={() => setActiveCell({ row: rowIdx, col: 0 })}
                          className={`sticky left-0 z-10 w-[44px] min-w-[44px] px-1 py-1.5 border-r border-b border-gray-300 text-[10px] font-mono text-center select-none cursor-pointer ${
                            isRowActive
                              ? 'bg-emerald-100 text-emerald-900 font-bold border-r-emerald-600'
                              : 'bg-[#f3f4f6] text-gray-500 font-medium'
                          }`}
                        >
                          {rowIdx + 1}
                        </td>

                        {/* Data Cells */}
                        {visibleColumns.map((col, colIdx) => {
                          const isCellActive =
                            activeCell?.row === rowIdx && activeCell?.col === colIdx;
                          const raw = col.getValue(order);

                          return (
                            <td
                              key={`${order.id ?? rowIdx}-${col.key}`}
                              onClick={() => setActiveCell({ row: rowIdx, col: colIdx })}
                              style={{ maxWidth: col.width }}
                              className={`px-2 py-1.5 border-r border-b border-gray-200 truncate cursor-cell select-text ${
                                col.align === 'right'
                                  ? 'text-right font-mono tabular-nums'
                                  : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                              } ${
                                isCellActive
                                  ? 'ring-2 ring-inset ring-emerald-600 bg-emerald-50/60 relative z-[1]'
                                  : ''
                              } ${col.key === 'shipToPartyName' ? 'font-semibold text-gray-900' : 'text-gray-800'}`}
                            >
                              {col.type === 'status' ? (
                                <span
                                  className={`inline-block px-2 py-0.5 text-[10px] font-bold rounded border ${getStatusBadgeStyle(
                                    String(raw)
                                  )}`}
                                >
                                  {raw || '—'}
                                </span>
                              ) : col.type === 'number' ? (
                                <span>{formatNumberCell(raw)}</span>
                              ) : col.type === 'attachments' ? (
                                order.attachments && order.attachments.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setGalleryState({ images: order.attachments!, index: 0 });
                                    }}
                                    className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 text-[10px] font-bold transition-colors"
                                  >
                                    {order.attachments.length} img
                                  </button>
                                ) : (
                                  <span className="text-gray-300">—</span>
                                )
                              ) : (
                                <span>{raw}</span>
                              )}
                            </td>
                          );
                        })}

                        {/* Sticky Right Actions Column */}
                        <td
                          className={`sticky right-0 z-10 w-[76px] min-w-[76px] px-1.5 py-1 border-l border-b border-gray-300 text-center ${
                            rowIdx % 2 === 1 ? 'bg-[#f8f9fb]' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => order.id !== undefined && onEdit(order.id)}
                              className="p-1 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded transition-colors"
                              title="Edit Row"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(order)}
                              className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                              title="Delete Row"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Excel Sheet Tab & Summary Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#f3f4f6] border-t border-gray-300 text-[11px] font-semibold text-gray-700">
          <div className="flex items-center gap-3">
            <div className="px-3 py-0.5 bg-white border border-gray-300 border-t-2 border-t-emerald-600 rounded-b text-emerald-800 font-bold text-[10px] uppercase tracking-wider shadow-xs -mt-2 pt-1">
              Sheet1: Orders ({filteredAndSortedOrders.length}
              {filteredAndSortedOrders.length !== activeOrders.length ? ` / ${activeOrders.length}` : ''})
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-[11px]">
            <span>
              <span className="text-gray-500 font-sans font-semibold mr-1">ITEM QTY:</span>
              <span className="text-gray-900 font-bold">{totals.itemQty.toLocaleString('en-IN')}</span>
            </span>
            {showAllColumns && (
              <>
                <span>
                  <span className="text-gray-500 font-sans font-semibold mr-1">DEL QTY:</span>
                  <span className="text-gray-900 font-bold">{totals.delQty.toLocaleString('en-IN')}</span>
                </span>
                <span>
                  <span className="text-gray-500 font-sans font-semibold mr-1">VALUE:</span>
                  <span className="text-emerald-800 font-bold">{totals.value.toLocaleString('en-IN')}</span>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Delete Order Row?</h3>
            <p className="text-sm text-gray-600">
              Delete record for{' '}
              <span className="font-semibold text-gray-900">
                {getPartyName(deleteTarget) || deleteTarget['SALES ORDER'] || 'this order'}
              </span>
              {deleteTarget['SALES ORDER'] ? ` (SO: ${deleteTarget['SALES ORDER']})` : ''}? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proof Gallery Lightbox */}
      {galleryState && (
        <div
          className="fixed inset-0 z-[200] bg-black/95 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-300"
          onClick={() => setGalleryState(null)}
        >
          <div
            className="relative w-full max-w-4xl flex flex-col items-center gap-6"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={galleryState.images[galleryState.index]}
              className="max-w-full max-h-[75vh] object-contain rounded-2xl shadow-2xl animate-in zoom-in-95 duration-300"
              alt="Proof"
            />
            <div className="flex gap-4">
              {galleryState.images.length > 1 && (
                <button
                  onClick={() =>
                    setGalleryState({
                      ...galleryState,
                      index: (galleryState.index - 1 + galleryState.images.length) % galleryState.images.length,
                    })
                  }
                  className="p-4 bg-white/10 text-white rounded-full border border-white/20 hover:bg-white/20 transition-all"
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
              )}
              <button
                onClick={() => setGalleryState(null)}
                className="px-10 py-4 bg-white text-gray-900 rounded-full font-black uppercase tracking-widest text-xs hover:bg-gray-100 transition-all shadow-xl"
              >
                Close Viewer
              </button>
              {galleryState.images.length > 1 && (
                <button
                  onClick={() =>
                    setGalleryState({
                      ...galleryState,
                      index: (galleryState.index + 1) % galleryState.images.length,
                    })
                  }
                  className="p-4 bg-white/10 text-white rounded-full border border-white/20 hover:bg-white/20 transition-all"
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrdersList;