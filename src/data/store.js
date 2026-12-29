// The data seam. Pages import from here and never know which is behind it:
// the in-browser demo store (no keys) or Supabase (keys present).
import { isSupabaseConfigured } from '../lib/supabase'
import * as mock from './mockStore'
import * as db from './dbStore'

const impl = isSupabaseConfigured ? db : mock
export const isLive = isSupabaseConfigured

export const useStore = impl.useStore
export const getState = impl.getState
export const createJob = (...a) => impl.createJob(...a)
export const ingestGhlBooking = (...a) => impl.ingestGhlBooking(...a)
export const simulateGhlBooking = (...a) => impl.simulateGhlBooking(...a)
export const patchJob = (...a) => impl.patchJob(...a)
export const setStage = (...a) => impl.setStage(...a)
export const deleteJob = (...a) => impl.deleteJob(...a)
export const editVisit = (...a) => impl.editVisit(...a)
export const addPayDay = (...a) => impl.addPayDay(...a)
export const removePayDay = (...a) => impl.removePayDay(...a)
export const editPayDay = (...a) => impl.editPayDay(...a)
export const publishTimesheets = (...a) => impl.publishTimesheets(...a)
export const sendTimesheet = (...a) => impl.sendTimesheet(...a)
export const answerTimesheet = (...a) => impl.answerTimesheet(...a)
export const editTimeEntry = (...a) => impl.editTimeEntry(...a)
export const updateWorks = (...a) => impl.updateWorks(...a)
export const addOrderMaterial = (...a) => impl.addOrderMaterial(...a)
export const setMaterial = (...a) => impl.setMaterial(...a)
export const submitWorksDay = (...a) => impl.submitWorksDay(...a)
export const setReported = (...a) => impl.setReported(...a)
export const dispatchJob = (...a) => impl.dispatchJob(...a)
export const setInvoiceEachDay = (...a) => impl.setInvoiceEachDay(...a)
export const sendTemplate = (...a) => impl.sendTemplate(...a)
export const clockOn = (...a) => impl.clockOn(...a)
export const addTimeEntry = (...a) => impl.addTimeEntry(...a)
export const deleteTimeEntry = (...a) => impl.deleteTimeEntry(...a)
export const setPayStatus = (...a) => impl.setPayStatus(...a)
export const setDivisionPay = (...a) => impl.setDivisionPay(...a)
export const setDivisionSetting = (...a) => impl.setDivisionSetting(...a)
export const setTemplate = (...a) => impl.setTemplate(...a)
export const setCompany = (...a) => impl.setCompany(...a)
export const addMaterial = (...a) => impl.addMaterial(...a)
export const deleteMaterial = (...a) => impl.deleteMaterial(...a)
export const submitReport = (...a) => impl.submitReport(...a)
export const submitSheet = (...a) => impl.submitSheet(...a)
export const raiseInvoice = (...a) => impl.raiseInvoice(...a)
export const markPaid = (...a) => impl.markPaid(...a)
export const remindInvoice = (...a) => impl.remindInvoice(...a)
export const upsertRate = (...a) => impl.upsertRate(...a)
export const deleteRate = (...a) => impl.deleteRate(...a)
export const addPerson = (...a) => impl.addPerson(...a)
export const setMembership = (...a) => impl.setMembership(...a)
export const updatePerson = (...a) => impl.updatePerson(...a)
export const addDivision = (...a) => impl.addDivision(...a)
export const setIntegration = (...a) => impl.setIntegration(...a)
export const addNote = (...a) => impl.addNote(...a)
export const deleteNote = (...a) => impl.deleteNote(...a)
export const resetDemo = (...a) => impl.resetDemo(...a)
export const rememberDivision = (...a) => impl.rememberDivision(...a)
// live only
export const loadAll = () => (impl.loadAll ? impl.loadAll() : Promise.resolve())
export const resetStore = () => (impl.reset ? impl.reset() : undefined)

export const startRealtime = (...a) => (impl.startRealtime ? impl.startRealtime(...a) : null)
export const stopRealtime = (...a) => (impl.stopRealtime ? impl.stopRealtime(...a) : null)

export const closeJob = (...a) => impl.closeJob(...a)
export const CLOSE_REASONS = impl.CLOSE_REASONS || []
