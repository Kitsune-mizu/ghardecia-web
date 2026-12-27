import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowRight, CheckCircle2, CircleHelp, FileCheck2, LoaderCircle, LockKeyhole, ShieldCheck, ImagePlus, KeyRound, Download, Trash2, X, ZoomIn, ZoomOut, RotateCcw, type LucideIcon } from 'lucide-react'
import { addPngTextMetadata, compareImageQuality, createImageDifferenceViews, embedLsbMessage, extractLsbPayload, readPngTextMetadata, sha256Hex } from '../lib/crypto-suite'
import { deleteProtectedImage, decryptEncryptedImage, encryptProtectedImage, fetchProtectedImage, listProtectedImages, storeEncryptedImage, type ProtectedImageAsset } from '../lib/secure-media'
import { clearCryptoHistory, deleteCryptoHistoryEntry, loadCryptoHistory, loadCryptoWorkflow, removeCryptoHistoryForAsset, saveCryptoWorkflow, type CryptoHistoryEntry, type CryptoWorkflowSnapshot } from '../lib/crypto-history'
import { ConfirmDialog, RefreshButton } from './shared'

type CryptoTab = 'workflow' | 'inspect' | 'drive'

export function createEmptyCryptoWorkflow(): CryptoWorkflowSnapshot {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(), createdAt: now, updatedAt: now, stage: 'embed',
    originalName: '', outputName: '',
    hiddenText: '© Ghardecia Bakery · Foto produk resmi',
    description: 'Foto produk asli milik Ghardecia Bakery. Tidak untuk digunakan ulang tanpa izin.',
    metadata: {
      title: 'Ghardecia Bakery · Product Image',
      author: 'Ghardecia Bakery',
      source: 'Ghardecia Bakery',
      copyright: '© Ghardecia Bakery',
    },
    originalBlob: null, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null,
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function CryptoLab({ notify }: { notify: (message: string, tone?: 'success' | 'error' | 'info') => void }) {
  const [activeTool, setActiveTool] = useState<CryptoTab>('workflow')
  const [workflow, setWorkflow] = useState<CryptoWorkflowSnapshot>(() => createEmptyCryptoWorkflow())
  const [history, setHistory] = useState<CryptoHistoryEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [historyDeleteTarget, setHistoryDeleteTarget] = useState<CryptoHistoryEntry | null>(null)
  const [historyDeleteBusy, setHistoryDeleteBusy] = useState(false)

  const originalPreview = useMemo(() => workflow.originalBlob ? URL.createObjectURL(workflow.originalBlob) : '', [workflow.originalBlob])
  const stegoPreview = useMemo(() => workflow.stegoBlob ? URL.createObjectURL(workflow.stegoBlob) : '', [workflow.stegoBlob])
  useEffect(() => () => { if (originalPreview) URL.revokeObjectURL(originalPreview) }, [originalPreview])
  useEffect(() => () => { if (stegoPreview) URL.revokeObjectURL(stegoPreview) }, [stegoPreview])

  useEffect(() => {
    let alive = true
    Promise.all([loadCryptoWorkflow(), loadCryptoHistory()])
      .then(([saved, entries]) => {
        if (!alive) return
        if (saved) setWorkflow(saved)
        setHistory(entries)
      })
      .catch((cause) => { if (alive) notify(cause instanceof Error ? cause.message : 'Riwayat lokal tidak dapat dibaca.', 'error') })
      .finally(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [notify])

  const persist = async (next: CryptoWorkflowSnapshot) => {
    setWorkflow(next)
    try {
      await saveCryptoWorkflow(next)
      setHistory(await loadCryptoHistory())
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Gagal menyimpan proses ke penyimpanan browser.', 'error')
    }
  }

  const updateWorkflow = (patch: Partial<CryptoWorkflowSnapshot>) => {
    void persist({ ...workflow, ...patch, updatedAt: new Date().toISOString() })
  }

  const chooseOriginal = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return notify('File yang dipilih harus berupa gambar.', 'error')
    const next = createEmptyCryptoWorkflow()
    next.originalName = file.name
    next.outputName = (file.name.replace(/\.[^.]+$/, '') || 'ghardecia-product') + '-protected.png'
    next.originalBlob = file
    void persist(next)
  }

  const embed = async () => {
    if (!workflow.originalBlob) return notify('Pilih file gambar asli terlebih dahulu.', 'error')
    if (!workflow.hiddenText.trim() && !workflow.description.trim()) return notify('Isi minimal teks atau deskripsi tersembunyi.', 'error')
    setBusy(true)
    try {
      const encoded = await embedLsbMessage(workflow.originalBlob, workflow.hiddenText.trim(), workflow.description.trim())
      const rawPng = await (await fetch(encoded.dataUrl)).blob()
      const stegoBlob = await addPngTextMetadata(rawPng, {
        title: workflow.metadata.title || workflow.outputName,
        description: workflow.description.trim(),
        author: workflow.metadata.author.trim(),
        source: workflow.metadata.source.trim(),
        copyright: workflow.metadata.copyright.trim(),
        comment: workflow.hiddenText.trim(),
      })
      const [payload, comparison, hash] = await Promise.all([
        extractLsbPayload(stegoBlob),
        compareImageQuality(workflow.originalBlob, stegoBlob),
        sha256Hex(stegoBlob),
      ])
      if (payload.text !== workflow.hiddenText.trim() || payload.description !== workflow.description.trim()) {
        throw new Error('Verifikasi ulang gagal: payload teks atau deskripsi tidak cocok.')
      }
      const bitmap = await createImageBitmap(stegoBlob)
      const width = bitmap.width
      const height = bitmap.height
      bitmap.close()
      const payloadBytes = new TextEncoder().encode(payload.text + payload.description).length
      const capacityBytes = Math.max(0, Math.floor((width * height * 3) / 8) - 12)
      const requestedName = workflow.outputName.trim() || 'ghardecia-protected'
      const outputName = requestedName.toLowerCase().endsWith('.png') ? requestedName : requestedName + '.png'
      const next: CryptoWorkflowSnapshot = {
        ...workflow, stage: 'embed', outputName,
        stegoBlob, encryptedBlob: null, driveAsset: null,
        analysis: {
          width, height, originalBytes: workflow.originalBlob.size, stegoBytes: stegoBlob.size,
          payloadBytes, capacityBytes, mse: comparison.mse ?? 0, psnr: comparison.psnr ?? 0,
          changedPixels: comparison.changedPixels ?? 0, totalPixels: comparison.totalPixels,
          changedPixelPercent: comparison.changedPixelPercent ?? 0,
          mae: comparison.mae ?? 0, maxDelta: comparison.maxDelta ?? 0,
          changedChannels: comparison.changedChannels ?? 0,
          sizeDeltaBytes: stegoBlob.size - workflow.originalBlob.size,
          sizeDeltaPercent: workflow.originalBlob.size
            ? ((stegoBlob.size - workflow.originalBlob.size) / workflow.originalBlob.size) * 100 : 0,
          hash,
        },
        updatedAt: new Date().toISOString(),
      }
      await persist(next)
      notify('Informasi berhasil disisipkan, diverifikasi, dan disimpan pada riwayat browser.', 'success')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Proses steganografi gagal.', 'error')
    } finally { setBusy(false) }
  }

  const goToEncryption = () => {
    if (!workflow.stegoBlob) return notify('Sisipkan dan verifikasi informasi terlebih dahulu.', 'error')
    updateWorkflow({ stage: 'encrypt', encryptedBlob: null, driveAsset: null })
    notify('File hasil steganografi diteruskan ke tahap enkripsi tanpa perlu memilih ulang.', 'info')
  }

  const encrypt = async () => {
    if (!workflow.stegoBlob) return notify('Belum ada PNG hasil steganografi.', 'error')
    if (!workflow.outputName.trim()) return notify('Nama file wajib diisi.', 'error')
    setBusy(true)
    try {
      const safeName = workflow.outputName.toLowerCase().endsWith('.png') ? workflow.outputName.trim() : workflow.outputName.trim() + '.png'
      const encryptedBlob = await encryptProtectedImage(workflow.stegoBlob, safeName)
      const encryptedHash = await sha256Hex(encryptedBlob)
      const next = {
        ...workflow, outputName: safeName, encryptedBlob, driveAsset: null,
        analysis: workflow.analysis ? { ...workflow.analysis, encryptedHash } : null,
        updatedAt: new Date().toISOString(),
      }
      await persist(next)
      notify('Enkripsi AES-256-GCM selesai. File .enc siap diunduh lokal atau disimpan ke Drive.', 'success')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Enkripsi gagal. Pastikan Edge Function dan secret AES aktif.', 'error')
    } finally { setBusy(false) }
  }

  const saveEncryptedToDrive = async () => {
    if (!workflow.encryptedBlob) return notify('Enkripsi file terlebih dahulu.', 'error')
    setBusy(true)
    try {
      const stored = await storeEncryptedImage(workflow.encryptedBlob, workflow.outputName)
      await persist({ ...workflow, driveAsset: stored.asset, updatedAt: new Date().toISOString() })
      notify('File terenkripsi berhasil disimpan ke folder Google Drive yang terhubung.', 'success')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Gagal menyimpan file terenkripsi ke Google Drive.', 'error')
    } finally { setBusy(false) }
  }

  const resetAll = async () => {
    if (resetBusy) return
    setResetBusy(true)
    try {
      await clearCryptoHistory()
      setWorkflow(createEmptyCryptoWorkflow())
      setHistory([])
      setResetConfirmOpen(false)
      notify('Proses dan riwayat lokal sudah direset. File terenkripsi di Google Drive tetap aman.', 'success')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Riwayat tidak dapat direset.', 'error')
    } finally {
      setResetBusy(false)
    }
  }
  
  const deleteHistoryEntry = async () => {
    if (!historyDeleteTarget || historyDeleteBusy) return
    setHistoryDeleteBusy(true)
    try {
      await deleteCryptoHistoryEntry(historyDeleteTarget.id)
      if (workflow.id === historyDeleteTarget.id) setWorkflow(createEmptyCryptoWorkflow())
      setHistory(await loadCryptoHistory())
      setHistoryDeleteTarget(null)
      notify('Catatan riwayat lokal berhasil dihapus. File di Google Drive tidak ikut dihapus.', 'success')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'Gagal menghapus catatan riwayat.', 'error')
    } finally {
      setHistoryDeleteBusy(false)
    }
  }

  const handleDriveAssetDeleted = async (assetId: string) => {
    await removeCryptoHistoryForAsset(assetId)
    const [savedWorkflow, entries] = await Promise.all([loadCryptoWorkflow(), loadCryptoHistory()])
    if (savedWorkflow) setWorkflow(savedWorkflow)
    setHistory(entries)
  }

  const tabs: { key: CryptoTab; title: string; description: string; icon: LucideIcon }[] = [
    { key: 'workflow', title: 'Proses gambar', description: 'Sisipkan · analisis · enkripsi', icon: ImagePlus },
    { key: 'inspect', title: 'Uji & dekripsi', description: 'Deteksi payload · buka .enc', icon: FileCheck2 },
    { key: 'drive', title: 'Galeri Drive', description: 'Aset terenkripsi yang tersimpan', icon: LockKeyhole },
  ]

  return (
    <div className="admin-pane crypto-pane">
      <div className="admin-pane-title crypto-title-row">
        <div><span className="eyebrow-mini">GHARDECIA SECURE IMAGE WORKSPACE</span><h2>Crypto Lab · Foto Produk</h2><p>Satu alur kerja dari foto asli sampai file terenkripsi. Metadata, teks tersembunyi, analisis piksel, dan file Drive dikelola terpisah agar mudah diperiksa.</p></div>
        <button className="button-outline crypto-reset-button" onClick={() => setResetConfirmOpen(true)} disabled={!loaded || busy || resetBusy}><X size={15} /> Reset riwayat</button>
      </div>
      <div className="crypto-persistence-note"><ShieldCheck size={17} /><p><strong>{loaded ? 'Penyimpanan lokal aktif.' : 'Memulihkan riwayat...'}</strong> Proses aktif dan file hasil disimpan di IndexedDB browser ini, bukan di server. Reload halaman tidak menghapusnya; tombol Reset menghapus proses dan riwayat. Ketersediaan tetap mengikuti kebijakan penyimpanan browser/perangkat.</p></div>
      <div className="crypto-tool-nav crypto-tool-nav-three" role="tablist" aria-label="Fitur Crypto Lab">
        {tabs.map(({ key, title, description, icon: Icon }) => <button key={key} role="tab" aria-selected={activeTool === key} className={activeTool === key ? 'crypto-tool-tab active' : 'crypto-tool-tab'} onClick={() => setActiveTool(key)}><span className="crypto-tool-icon"><Icon size={18} /></span><span><strong>{title}</strong><small>{description}</small></span></button>)}
      </div>

      {activeTool === 'workflow' && <div className="crypto-module">
        <div className="crypto-workflow crypto-workflow-new">
          <div className={workflow.stage === 'embed' ? 'crypto-workflow-step active' : 'crypto-workflow-step complete'}><span>01</span><div><strong>Sisipkan metadata</strong><small>LSB + PNG iTXt/XMP</small></div></div><ArrowRight className="crypto-workflow-arrow" size={16} />
          <div className={workflow.stage === 'encrypt' ? 'crypto-workflow-step active' : 'crypto-workflow-step'}><span>02</span><div><strong>Enkripsi & simpan</strong><small>AES-256-GCM</small></div></div>
        </div>

        {workflow.stage === 'embed' && <>
          <div className="crypto-module-heading"><div><span className="eyebrow-mini">STEP 01 / INSERT</span><h3>Pilih satu gambar, isi informasi yang akan dibawa</h3><p>Teks disisipkan ke piksel. Deskripsi, pembuat, asal gambar, dan hak cipta juga ditulis sebagai metadata PNG agar dapat dibaca aplikasi pemeriksa metadata.</p></div><span className="crypto-algo-pill">PNG · LSB + iTXt</span></div>
          <div className="crypto-control-grid">
            <label className="crypto-field crypto-field-full"><span>1. File gambar asli</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseOriginal(event.target.files?.[0] ?? null)} /></label>
            {workflow.originalName && <p className="crypto-file-note"><ImagePlus size={15} /> {workflow.originalName} · {workflow.originalBlob ? (workflow.originalBlob.size / 1024).toFixed(1) + ' KB' : 'file tersimpan'}</p>}
            <label className="crypto-field crypto-field-full"><span>2. Teks tersembunyi (steganografi)</span><textarea rows={2} maxLength={5000} value={workflow.hiddenText} onChange={(event) => updateWorkflow({ hiddenText: event.target.value, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Contoh: © Ghardecia Bakery · Foto produk resmi" /></label>
            <label className="crypto-field crypto-field-full"><span>3. Deskripsi gambar (LSB + metadata Description)</span><textarea rows={3} maxLength={5000} value={workflow.description} onChange={(event) => updateWorkflow({ description: event.target.value, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Deskripsi, identitas produk, atau keterangan kepemilikan..." /></label>
            <label className="crypto-field"><span>4. Judul gambar (Title)</span><input value={workflow.metadata.title} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, title: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Nama foto produk" /></label>
            <label className="crypto-field"><span>5. Pembuat / Author</span><input value={workflow.metadata.author} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, author: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Ghardecia Bakery" /></label>
            <label className="crypto-field"><span>6. Asal / Source</span><input value={workflow.metadata.source} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, source: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="Foto internal / nama fotografer / sumber" /></label>
            <label className="crypto-field"><span>7. Hak cipta / Copyright</span><input value={workflow.metadata.copyright} onChange={(event) => updateWorkflow({ metadata: { ...workflow.metadata, copyright: event.target.value }, stegoBlob: null, encryptedBlob: null, analysis: null, driveAsset: null })} placeholder="© Ghardecia Bakery" /></label>
            <label className="crypto-field crypto-field-full"><span>8. Nama output PNG</span><input value={workflow.outputName} onChange={(event) => updateWorkflow({ outputName: event.target.value, encryptedBlob: null, driveAsset: null })} placeholder="foto-produk-protected.png" /></label>
          </div>
          <div className="crypto-actions"><button className="button-primary" onClick={() => void embed()} disabled={busy || !loaded || !workflow.originalBlob}>{busy ? <LoaderCircle size={15} className="spin" /> : <ImagePlus size={15} />} Sisipkan & analisis gambar</button><span>Informasi akan diverifikasi ulang setelah disisipkan.</span></div>

          {workflow.stegoBlob && workflow.analysis && <>
            <div className="crypto-module-heading"><div><span className="eyebrow-mini">ANALYSIS RESULT</span><h3>Foto asli dibandingkan dengan hasil steganografi</h3><p>Semua angka dihitung dari data gambar yang diproses, bukan nilai perkiraan.</p></div><span className="crypto-algo-pill">VERIFIED</span></div>
            <div className="crypto-compare-grid"><figure><img src={originalPreview} alt="Foto asli" /><figcaption><strong>Foto asli</strong><small>{workflow.originalName}</small></figcaption></figure><figure><img src={stegoPreview} alt="Foto hasil steganografi" /><figcaption><strong>Foto dengan metadata</strong><small>{workflow.outputName}</small></figcaption></figure></div>
            <div className="crypto-steg-metrics crypto-metrics-detailed">
              <div><span>RESOLUSI</span><strong>{workflow.analysis.width} × {workflow.analysis.height}</strong><small>{workflow.analysis.totalPixels.toLocaleString('id-ID')} piksel</small></div>
              <div><span>PAYLOAD LSB</span><strong>{workflow.analysis.payloadBytes.toLocaleString('id-ID')} B</strong><small>dari {workflow.analysis.capacityBytes.toLocaleString('id-ID')} B kapasitas</small></div>
              <div><span>UKURAN FILE</span><strong>{(workflow.analysis.stegoBytes / 1024).toFixed(2)} KB</strong><small>Asli {(workflow.analysis.originalBytes / 1024).toFixed(2)} KB · Δ {((workflow.analysis.sizeDeltaBytes ?? 0) / 1024).toFixed(2)} KB ({(workflow.analysis.sizeDeltaPercent ?? 0).toFixed(2)}%)</small></div>
              <div><span>MSE</span><strong>{workflow.analysis.mse.toFixed(8)}</strong><small>Mean squared error · RGB</small></div>
              <div><span>MAE</span><strong>{(workflow.analysis.mae ?? 0).toFixed(6)}</strong><small>Mean absolute error · RGB</small></div>
              <div><span>PSNR</span><strong>{workflow.analysis.psnr === Infinity ? '∞' : workflow.analysis.psnr.toFixed(2)} dB</strong><small>Signal-to-noise ratio</small></div>
              <div><span>PIXEL BERUBAH</span><strong>{workflow.analysis.changedPixelPercent.toFixed(4)}%</strong><small>{workflow.analysis.changedPixels.toLocaleString('id-ID')} / {workflow.analysis.totalPixels.toLocaleString('id-ID')}</small></div>
              <div><span>DELTA KANAL RGB</span><strong>{(workflow.analysis.changedChannels ?? 0).toLocaleString('id-ID')}</strong><small>Perubahan maksimum {workflow.analysis.maxDelta ?? 0} level / kanal</small></div>
            </div>
            <CryptoComparisonCharts originalBytes={workflow.analysis.originalBytes} resultBytes={workflow.analysis.stegoBytes} changedPercent={workflow.analysis.changedPixelPercent} />
            {workflow.originalBlob && workflow.stegoBlob && <ImageDifferenceViewer originalBlob={workflow.originalBlob} resultBlob={workflow.stegoBlob} />}
            <div className="crypto-metadata-summary"><strong>Metadata yang ditulis ke file PNG</strong><div><span>Description</span><p>{workflow.description || '—'}</p></div><div><span>Author</span><p>{workflow.metadata.author || '—'}</p></div><div><span>Source / Origin</span><p>{workflow.metadata.source || '—'}</p></div><div><span>Copyright</span><p>{workflow.metadata.copyright || '—'}</p></div><div><span>SHA-256 fingerprint</span><code>{workflow.analysis.hash}</code></div></div>
            <div className="crypto-next-actions"><button className="button-outline" onClick={() => downloadBlob(workflow.stegoBlob!, workflow.outputName || 'ghardecia-protected.png')}><Download size={15} /> Simpan PNG lokal</button><button className="button-primary" onClick={goToEncryption}><ArrowRight size={15} /> Lanjut ke enkripsi nama file</button></div>
          </>}
          <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Catatan metadata:</strong> Windows Explorer tidak selalu menampilkan semua field PNG pada tab Details. Data Description/Author/Source ditanam di chunk PNG iTXt dan XMP serta dapat dibaca melalui halaman Uji & Dekripsi atau aplikasi pembaca metadata. Tab Digital Signatures bukan kolom metadata gambar; itu untuk tanda tangan sertifikat digital.</p></div>
        </>}

        {workflow.stage === 'encrypt' && <>
          <div className="crypto-module-heading"><div><span className="eyebrow-mini">STEP 02 / ENCRYPT</span><h3>Enkripsi file dan nama aslinya</h3><p>PNG hasil langkah pertama sudah dibawa otomatis ke tahap ini. Nama asli dimasukkan ke dalam metadata terenkripsi dan tidak dipakai sebagai nama file Drive.</p></div><span className="crypto-algo-pill">AES-256-GCM</span></div>
          <div className="crypto-encrypt-layout">
            <div className="crypto-encrypt-preview">{stegoPreview ? <img src={stegoPreview} alt="Pratinjau PNG sebelum enkripsi" /> : <div className="crypto-steg-placeholder"><ImagePlus size={25} /><strong>PNG tidak tersedia</strong></div>}<span>Pratinjau sebelum dienkripsi</span></div>
            <div className="crypto-encrypt-info">
              <label className="crypto-field"><span>Nama file asli yang akan dienkripsi</span><input value={workflow.outputName} onChange={(event) => updateWorkflow({ outputName: event.target.value, encryptedBlob: null, driveAsset: null })} placeholder="foto-produk-protected.png" /></label>
              <div className="crypto-info-grid crypto-info-grid-two"><div><strong>Isi file</strong><p>Seluruh PNG, teks LSB, deskripsi dan metadata XMP dienkripsi bersama.</p></div><div><strong>Nama file</strong><p>Nama normal juga tersimpan di dalam envelope AES-GCM dan pada database dalam bentuk terenkripsi.</p></div><div><strong>Kunci AES</strong><p>Kunci 256-bit hanya ada pada secret Edge Function Supabase, bukan di browser.</p></div><div><strong>Google Drive</strong><p>File disimpan dengan nama acak berbentuk UUID.enc agar nama normal tidak terbaca di folder Drive.</p></div></div>
              <div className="crypto-actions"><button className="button-primary" onClick={() => void encrypt()} disabled={busy || !workflow.stegoBlob}>{busy ? <LoaderCircle size={15} className="spin" /> : <LockKeyhole size={15} />} Enkripsi file + nama (AES-256)</button><button className="button-outline" onClick={() => updateWorkflow({ stage: 'embed' })}><ArrowRight size={15} /> Kembali ke langkah 1</button></div>
            </div>
          </div>
          {workflow.encryptedBlob && <div className="crypto-encrypted-result">
            <div className="crypto-module-heading"><div><span className="eyebrow-mini">ENCRYPTION COMPLETE</span><h3>File terenkripsi siap disimpan</h3><p>Isi .enc tidak dapat dipratinjau sebagai gambar sebelum didekripsi. Pratinjau di samping tetap memperlihatkan PNG sumbernya.</p></div><span className="crypto-algo-pill">GHA1 · AES-GCM</span></div>
            <div className="crypto-steg-metrics crypto-metrics-four">
              <div><span>NAMA FILE LOKAL</span><strong>{workflow.outputName.replace(/\.png$/i, '')}.enc</strong><small>Nama file normal tidak ditampilkan di Drive</small></div>
              <div><span>UKURAN TERENKRIPSI</span><strong>{(workflow.encryptedBlob.size / 1024).toFixed(2)} KB</strong><small>Termasuk header, IV, dan authentication tag</small></div>
              <div><span>ALGORITMA</span><strong>AES-256-GCM</strong><small>IV acak 96-bit untuk setiap enkripsi</small></div>
              <div><span>INTEGRITAS</span><strong>SHA-256</strong><small>Fingerprint blob .enc</small></div>
            </div>
            {workflow.analysis?.encryptedHash && <div className="crypto-fingerprint"><span>SHA-256 FILE .ENC</span><code>{workflow.analysis.encryptedHash}</code></div>}
            <div className="crypto-next-actions"><button className="button-outline" onClick={() => downloadBlob(workflow.encryptedBlob!, workflow.outputName.replace(/\.png$/i, '') + '.enc')}><Download size={15} /> Simpan file .enc lokal</button><button className="button-primary" onClick={() => void saveEncryptedToDrive()} disabled={busy || Boolean(workflow.driveAsset)}>{busy ? <LoaderCircle size={15} className="spin" /> : <LockKeyhole size={15} />} {workflow.driveAsset ? 'Tersimpan di Drive' : 'Simpan file terenkripsi ke Drive'}</button></div>
            {workflow.driveAsset && <div className="crypto-drive-receipt"><CheckCircle2 size={17} /><div><strong>Berhasil disimpan ke Google Drive</strong><p>Nama normal: {workflow.driveAsset.filename}</p><p>Asset ID: <code>{workflow.driveAsset.id}</code></p><p>Ukuran file asli: {(workflow.driveAsset.byte_size / 1024).toFixed(2)} KB · {new Date(workflow.driveAsset.created_at).toLocaleString('id-ID')}</p><small>Di folder Drive, file tampil sebagai {workflow.driveAsset.id}.enc. Nama asli didekripsi hanya saat galeri admin dimuat.</small></div></div>}
          </div>}
          <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Alur penyimpanan:</strong> Simpan .enc lokal mengunduh file terenkripsi ke perangkat. Simpan ke Drive mengirim blob .enc yang sama ke backend; backend memvalidasi envelope, menyimpan ke Google Drive, lalu menyimpan metadata terenkripsi di Supabase.</p></div>
        </>}
      </div>}

      {activeTool === 'inspect' && <ImageInspector />}
      {activeTool === 'drive' && <EncryptedDriveLab notify={notify} onAssetDeleted={handleDriveAssetDeleted} />}
      <CryptoHistoryPanel history={history} onDelete={setHistoryDeleteTarget} />
      <ConfirmDialog open={resetConfirmOpen} title="Reset Crypto Lab?" description="Proses aktif dan riwayat yang tersimpan di browser ini akan dihapus. File terenkripsi yang sudah tersimpan di Google Drive tidak akan ikut terhapus." confirmLabel="Ya, reset riwayat" busyLabel="Mereset riwayat..." busy={resetBusy} variant="danger" icon={X} onConfirm={resetAll} onCancel={() => { if (!resetBusy) setResetConfirmOpen(false) }} />
      <ConfirmDialog open={Boolean(historyDeleteTarget)} title="Hapus catatan riwayat?" description={historyDeleteTarget ? (historyDeleteTarget.driveStored ? 'Catatan proses “' + (historyDeleteTarget.originalName || historyDeleteTarget.outputName) + '” akan dihapus dari riwayat lokal. File .enc yang tersimpan di Google Drive tetap ada.' : 'Catatan proses “' + (historyDeleteTarget.originalName || historyDeleteTarget.outputName) + '” akan dihapus dari riwayat lokal perangkat ini.') : ''} confirmLabel="Hapus catatan" busyLabel="Menghapus..." busy={historyDeleteBusy} variant="danger" icon={Trash2} onConfirm={deleteHistoryEntry} onCancel={() => { if (!historyDeleteBusy) setHistoryDeleteTarget(null) }} />
    </div>
  )
}

export function ImageDifferenceViewer({ originalBlob, resultBlob }: { originalBlob: Blob; resultBlob: Blob }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'mask' | 'overlay'>('mask')
  const [zoom, setZoom] = useState(1)
  const [isPanning, setIsPanning] = useState(false)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null)
  const [view, setView] = useState<{
    maskUrl: string
    overlayUrl: string
    width: number
    height: number
    changedPixels: number
    totalPixels: number
    changedPercent: number
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let urls: string[] = []
    setLoading(true)
    setError('')
    setView(null)
    createImageDifferenceViews(originalBlob, resultBlob)
      .then((result) => {
        if (cancelled) return
        const maskUrl = URL.createObjectURL(result.mask)
        const overlayUrl = URL.createObjectURL(result.overlay)
        urls = [maskUrl, overlayUrl]
        setView({
          maskUrl,
          overlayUrl,
          width: result.width,
          height: result.height,
          changedPixels: result.changedPixels,
          totalPixels: result.totalPixels,
          changedPercent: result.changedPercent,
        })
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Tidak dapat membuat visualisasi perbedaan.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => {
      cancelled = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [open, originalBlob, resultBlob])

  const updateZoom = (nextZoom: number) => {
    setZoom(Math.min(6, Math.max(1, Math.round(nextZoom * 4) / 4)))
  }

  const resetZoom = () => {
    updateZoom(1)
    viewportRef.current?.scrollTo({ left: 0, top: 0, behavior: 'smooth' })
  }

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || event.pointerType !== 'mouse' || event.button !== 0) return
    const viewport = event.currentTarget
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    }
    viewport.setPointerCapture(event.pointerId)
    setIsPanning(true)
  }

  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.currentTarget.scrollLeft = drag.scrollLeft - (event.clientX - drag.startX)
    event.currentTarget.scrollTop = drag.scrollTop - (event.clientY - drag.startY)
  }

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setIsPanning(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const switchMode = (nextMode: 'mask' | 'overlay') => {
    setMode(nextMode)
    resetZoom()
  }

  return (
    <section className="crypto-difference-panel">
      <div className="crypto-difference-heading">
        <div>
          <span className="eyebrow-mini">VISUAL PIXEL DIFFERENCE</span>
          <strong>Perjelas bagian gambar yang berubah</strong>
          <small>Periksa posisi piksel yang benar-benar berbeda antara foto asli dan hasil.</small>
        </div>
        <button type="button" className="button-outline" onClick={() => setOpen((current) => !current)}>
          {open ? <X size={14} /> : <ImagePlus size={14} />}
          {open ? 'Tutup visualisasi' : 'Lihat peta perbedaan'}
        </button>
      </div>
      {open && <>
        <div className="crypto-difference-modes">
          <button type="button" className={mode === 'mask' ? 'active' : ''} onClick={() => switchMode('mask')}>Citra hitam-putih</button>
          <button type="button" className={mode === 'overlay' ? 'active' : ''} onClick={() => switchMode('overlay')}>Sorotan merah</button>
        </div>
        {loading && <p className="crypto-file-note"><LoaderCircle size={14} className="spin" /> Menghitung dan membuat peta perbedaan...</p>}
        {error && <p className="crypto-error">{error}</p>}
        {view && <>
          <div className="crypto-difference-zoom">
            <div className="crypto-difference-zoom-actions">
              <button type="button" onClick={() => updateZoom(zoom - 0.5)} disabled={zoom <= 1} aria-label="Perkecil gambar" title="Perkecil">
                <ZoomOut size={15} />
              </button>
              <input
                type="range"
                min="1"
                max="6"
                step="0.25"
                value={zoom}
                onChange={(event) => updateZoom(Number(event.currentTarget.value))}
                aria-label="Tingkat zoom gambar"
                aria-valuetext={`${zoom} kali`}
              />
              <button type="button" onClick={() => updateZoom(zoom + 0.5)} disabled={zoom >= 6} aria-label="Perbesar gambar" title="Perbesar">
                <ZoomIn size={15} />
              </button>
              <strong>{zoom.toFixed(2).replace(/\.?0+$/, '')}×</strong>
              <button type="button" className="crypto-difference-reset-zoom" onClick={resetZoom} disabled={zoom === 1} title="Kembalikan ukuran awal">
                <RotateCcw size={13} /> Reset
              </button>
            </div>
            <small>Geser gambar dengan mouse saat diperbesar, atau gunakan scroll/trackpad. Di layar sentuh, geser langsung pada gambar.</small>
          </div>
          <div
            ref={viewportRef}
            className={`crypto-difference-image-wrap${zoom > 1 ? ' is-zoomed' : ''}${isPanning ? ' is-panning' : ''}`}
            onPointerDown={startPan}
            onPointerMove={movePan}
            onPointerUp={endPan}
            onPointerCancel={endPan}
            role="region"
            aria-label="Area pratinjau peta perbedaan gambar; dapat digeser saat diperbesar"
            tabIndex={0}
          >
            <img
              src={mode === 'mask' ? view.maskUrl : view.overlayUrl}
              alt={mode === 'mask' ? 'Mask hitam putih piksel yang berubah' : 'Foto hasil dengan piksel berubah ditandai merah'}
              className={mode === 'mask' ? 'crypto-difference-image mask' : 'crypto-difference-image overlay'}
              draggable={false}
              style={{ width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' }}
            />
          </div>
          <div className="crypto-difference-legend">
            {mode === 'mask'
              ? <><span><i className="difference-white" /> Putih: piksel RGB berubah</span><span><i className="difference-black" /> Hitam: tidak berubah</span></>
              : <><span><i className="difference-red" /> Merah: posisi piksel berubah pada foto hasil</span><span>Area lain: tampilan foto hasil</span></>}
          </div>
          <div className="crypto-difference-stats">
            <div><span>RESOLUSI</span><strong>{view.width} × {view.height}</strong></div>
            <div><span>PIKSEL BERUBAH</span><strong>{view.changedPixels.toLocaleString('id-ID')}</strong></div>
            <div><span>PERSENTASE</span><strong>{view.changedPercent.toFixed(4)}%</strong></div>
            <div><span>TOTAL PIKSEL</span><strong>{view.totalPixels.toLocaleString('id-ID')}</strong></div>
          </div>
          <p className="crypto-difference-note">Setiap titik ditentukan dari perbandingan nilai RGB asli secara langsung. Tidak dibuat kotak area karena perubahan LSB biasanya tersebar pada titik-titik kecil; kotak besar dapat memberi gambaran lokasi yang keliru.</p>
        </>}
      </>}
    </section>
  )
}

export function CryptoComparisonCharts({ originalBytes, resultBytes, changedPercent }: { originalBytes: number; resultBytes: number; changedPercent: number }) {
  const maxBytes = Math.max(originalBytes, resultBytes, 1)
  const originalWidth = Math.max(6, Math.round((originalBytes / maxBytes) * 100))
  const resultWidth = Math.max(6, Math.round((resultBytes / maxBytes) * 100))
  const safeChanged = Math.max(0, Math.min(100, changedPercent))
  const unchangedPercent = Math.max(0, 100 - safeChanged)
  const formatKb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`

  return (
    <div className="crypto-chart-grid">
      <div className="crypto-chart-card">
        <div className="crypto-chart-head">
          <strong>Perbandingan ukuran file</strong>
          <span>Asli vs Hasil</span>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Gambar asli</span><b>{formatKb(originalBytes)}</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill" style={{ width: `${originalWidth}%` }} /></div>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Gambar hasil</span><b>{formatKb(resultBytes)}</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill result" style={{ width: `${resultWidth}%` }} /></div>
        </div>
      </div>

      <div className="crypto-chart-card">
        <div className="crypto-chart-head">
          <strong>Distribusi perubahan piksel</strong>
          <span>{safeChanged.toFixed(2)}% berubah</span>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Piksel tetap sama</span><b>{unchangedPercent.toFixed(2)}%</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill result" style={{ width: `${unchangedPercent}%` }} /></div>
        </div>
        <div className="crypto-bar-row">
          <div className="crypto-bar-meta"><span>Piksel termodifikasi</span><b>{safeChanged.toFixed(2)}%</b></div>
          <div className="crypto-bar-track"><div className="crypto-bar-fill delta" style={{ width: `${Math.max(safeChanged > 0 ? 4 : 0, safeChanged)}%` }} /></div>
        </div>
      </div>
    </div>
  )
}
export function CryptoHistoryPanel({ history, onDelete }: { history: CryptoHistoryEntry[]; onDelete: (entry: CryptoHistoryEntry) => void }) {
  return <section className="crypto-history-panel">
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">LOCAL ACTIVITY</span><h3>Riwayat proses</h3><p>Catatan aktivitas lokal. Hapus catatan tidak menghapus file .enc di Drive.</p></div><span className="crypto-algo-pill">{history.length} RIWAYAT</span></div>
    {history.length ? <div className="crypto-history-list">{history.map((entry) => <article key={entry.id} className="crypto-history-row"><span className="crypto-history-state">{entry.driveStored ? <CheckCircle2 size={16} /> : <FileCheck2 size={16} />}</span><div><strong>{entry.originalName || 'File belum diberi nama'}</strong><small>{entry.outputName || 'Belum menghasilkan PNG'} · {new Date(entry.updatedAt).toLocaleString('id-ID')}</small><p>{entry.hiddenText || 'Tanpa teks'}{entry.description ? ' · ' + entry.description : ''} {entry.driveStored ? '· Tersimpan di Drive' : '· Riwayat lokal'}</p></div><span className="crypto-algo-pill">{entry.stage === 'encrypt' ? 'ENKRIPSI' : 'SISIPKAN'}</span><button type="button" className="crypto-history-delete" onClick={() => onDelete(entry)} title="Hapus catatan riwayat" aria-label={'Hapus riwayat ' + (entry.originalName || entry.outputName)}><Trash2 size={15} /></button></article>)}</div> : <div className="crypto-steg-placeholder crypto-history-empty"><FileCheck2 size={25} /><strong>Belum ada riwayat</strong><span>Pilih gambar dan mulai dari langkah sisipkan metadata.</span></div>}
  </section>
}

export function ImageInspector() {
  const [file, setFile] = useState<File | null>(null)
  const [reference, setReference] = useState<File | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [inspection, setInspection] = useState<{
    metadata: Awaited<ReturnType<typeof readPngTextMetadata>>
    payload: { text: string; description: string } | null
    width: number
    height: number
    hash: string
    comparison: Awaited<ReturnType<typeof compareImageQuality>> | null
  } | null>(null)
  const [inspectError, setInspectError] = useState('')
  const [encryptedFile, setEncryptedFile] = useState<File | null>(null)
  const [decrypting, setDecrypting] = useState(false)
  const [decrypted, setDecrypted] = useState<{ blob: Blob; filename: string } | null>(null)
  const [decryptError, setDecryptError] = useState('')
  const imagePreview = useMemo(() => file ? URL.createObjectURL(file) : '', [file])
  const decryptedPreview = useMemo(() => decrypted ? URL.createObjectURL(decrypted.blob) : '', [decrypted])
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview) }, [imagePreview])
  useEffect(() => () => { if (decryptedPreview) URL.revokeObjectURL(decryptedPreview) }, [decryptedPreview])

  const inspectImage = async () => {
    if (!file) return setInspectError('Pilih file gambar yang ingin diperiksa.')
    setInspecting(true); setInspectError(''); setInspection(null)
    try {
      const metadata = await readPngTextMetadata(file)
      let payload: { text: string; description: string } | null = null
      try { payload = await extractLsbPayload(file) } catch { payload = null }
      const bitmap = await createImageBitmap(file)
      const width = bitmap.width
      const height = bitmap.height
      bitmap.close()
      const [hash, comparison] = await Promise.all([
        sha256Hex(file),
        reference ? compareImageQuality(reference, file) : Promise.resolve(null),
      ])
      setInspection({ metadata, payload, width, height, hash, comparison })
    } catch (cause) {
      setInspectError(cause instanceof Error ? cause.message : 'Gagal memeriksa gambar.')
    } finally { setInspecting(false) }
  }

  const decryptFile = async () => {
    if (!encryptedFile) return setDecryptError('Pilih file .enc terlebih dahulu.')
    setDecrypting(true); setDecryptError(''); setDecrypted(null)
    try { setDecrypted(await decryptEncryptedImage(encryptedFile)) }
    catch (cause) { setDecryptError(cause instanceof Error ? cause.message : 'Dekripsi gagal. Periksa file dan secret AES di server.') }
    finally { setDecrypting(false) }
  }

  const metadataRows = inspection ? [
    ['Title / Judul', inspection.metadata.title],
    ['Description / Deskripsi', inspection.metadata.description],
    ['Author / Pembuat', inspection.metadata.author],
    ['Source / Origin', inspection.metadata.source],
    ['Copyright / Hak cipta', inspection.metadata.copyright],
    ['Comment', inspection.metadata.comment],
  ].filter(([, value]) => Boolean(value)) as Array<[string, string]> : []

  return <div className="crypto-module crypto-inspector">
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">TEST 01 / STEGANOGRAPHY</span><h3>Periksa apakah gambar memiliki teks tersembunyi</h3><p>Satu file cukup untuk mendeteksi payload. Foto asli kedua bersifat opsional untuk menghitung perbandingan piksel.</p></div><span className="crypto-algo-pill">LOCAL CHECK</span></div>
    <div className="crypto-reader-inputs">
      <label className="crypto-field"><span>Gambar yang ingin diuji</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setInspection(null); setInspectError('') }} />{file && <small>{file.name} · {(file.size / 1024).toFixed(1)} KB</small>}</label>
      <label className="crypto-field"><span>Foto asli untuk dibandingkan (opsional)</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setReference(event.target.files?.[0] ?? null); setInspection(null) }} />{reference && <small>{reference.name} · {(reference.size / 1024).toFixed(1)} KB</small>}</label>
    </div>
    <div className="crypto-actions"><button className="button-primary" onClick={() => void inspectImage()} disabled={inspecting || !file}>{inspecting ? <LoaderCircle size={15} className="spin" /> : <FileCheck2 size={15} />} Analisis gambar</button><button className="button-outline" onClick={() => { setFile(null); setReference(null); setInspection(null); setInspectError('') }}>Reset pemeriksaan</button></div>
    {inspectError && <p className="crypto-error">{inspectError}</p>}
    {inspection && <>
      <div className="crypto-inspect-status">{inspection.payload ? <CheckCircle2 size={19} /> : <CircleHelp size={19} />}<div><strong>{inspection.payload ? 'Payload steganografi ditemukan' : 'Tidak ditemukan payload LSB yang dikenali'}</strong><small>{inspection.payload ? 'Header GHB2/format lama dapat dibaca.' : 'File mungkin tidak memiliki pesan tersembunyi, atau pernah dikompres/diubah sehingga bit LSB hilang.'}</small></div></div>
      {imagePreview && <img className="crypto-inspect-preview" src={imagePreview} alt="Gambar yang diperiksa" />}
      <div className="crypto-steg-metrics crypto-metrics-four"><div><span>RESOLUSI</span><strong>{inspection.width} × {inspection.height}</strong><small>{(inspection.width * inspection.height).toLocaleString('id-ID')} piksel</small></div><div><span>UKURAN FILE</span><strong>{(file!.size / 1024).toFixed(2)} KB</strong><small>{file!.type || 'Tipe tidak diketahui'}</small></div><div><span>METADATA PNG</span><strong>{metadataRows.length} field</strong><small>iTXt / XMP terdeteksi</small></div><div><span>SHA-256</span><strong>Terhitung</strong><small>Fingerprint file</small></div></div>
      {inspection.payload && <div className="crypto-result-block"><span>ISI YANG DIEKSTRAK DARI PIXEL</span><label className="crypto-hidden-result"><strong>Teks tersembunyi</strong><textarea readOnly rows={2} value={inspection.payload.text} /></label><label className="crypto-hidden-result"><strong>Deskripsi tersembunyi</strong><textarea readOnly rows={3} value={inspection.payload.description || '(Payload lama tidak memiliki deskripsi)'} /></label></div>}
      <div className="crypto-metadata-summary"><strong>Rincian metadata file</strong>{metadataRows.length ? metadataRows.map(([key, value]) => <div key={key}><span>{key}</span><p>{value}</p></div>) : <p className="crypto-file-note">Tidak ada metadata PNG iTXt yang bisa dibaca pada file ini.</p>}<div><span>SHA-256 fingerprint (bukan tanda tangan sertifikat)</span><code>{inspection.hash}</code></div></div>
      {inspection.comparison && <>
        <div className="crypto-module-heading"><div><span className="eyebrow-mini">PIXEL COMPARISON</span><h3>Perbandingan foto asli dan gambar uji</h3></div></div>
        <div className="crypto-steg-metrics crypto-metrics-five"><div><span>DIMENSI SAMA</span><strong>{inspection.comparison.sameDimensions ? 'Ya' : 'Tidak'}</strong><small>Foto asli vs file uji</small></div><div><span>MSE</span><strong>{inspection.comparison.mse === null ? 'N/A' : inspection.comparison.mse.toFixed(6)}</strong><small>Mean squared error</small></div><div><span>MAE</span><strong>{inspection.comparison.mae === null ? 'N/A' : inspection.comparison.mae.toFixed(6)}</strong><small>Mean absolute error</small></div><div><span>PSNR</span><strong>{inspection.comparison.psnr === null ? 'N/A' : inspection.comparison.psnr === Infinity ? '∞ dB' : inspection.comparison.psnr.toFixed(2) + ' dB'}</strong><small>Peak signal-to-noise ratio</small></div><div><span>PIXEL BERUBAH</span><strong>{inspection.comparison.changedPixelPercent === null ? 'N/A' : inspection.comparison.changedPixelPercent.toFixed(4) + '%'}</strong><small>{inspection.comparison.changedPixels === null ? 'Dimensi berbeda' : inspection.comparison.changedPixels.toLocaleString('id-ID') + ' piksel'}</small></div></div>
        {inspection.comparison.changedPixelPercent !== null && <CryptoComparisonCharts originalBytes={reference!.size} resultBytes={file!.size} changedPercent={inspection.comparison.changedPixelPercent} />}
        {inspection.comparison.sameDimensions && reference && file && <ImageDifferenceViewer originalBlob={reference} resultBlob={file} />}
      </>}
      <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>SHA-256 bukan Digital Signature.</strong> Ini checksum/fingerprint untuk mengidentifikasi perubahan file. Tanda tangan digital berbasis sertifikat memerlukan pasangan kunci dan sertifikat tersendiri, bukan field Description atau Origin.</p></div>
    </>}
    <div className="crypto-section-divider" />
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">TEST 02 / AES DECRYPTION</span><h3>Dekripsi file .enc menjadi gambar normal</h3><p>Masukkan file yang sebelumnya dienkripsi oleh Crypto Lab. Server memverifikasi authentication tag AES-GCM, lalu mengembalikan PNG dengan nama aslinya.</p></div><span className="crypto-algo-pill">AES-256-GCM</span></div>
    <label className="crypto-field"><span>Upload file terenkripsi (.enc)</span><input type="file" accept=".enc,application/octet-stream" onChange={(event) => { setEncryptedFile(event.target.files?.[0] ?? null); setDecrypted(null); setDecryptError('') }} />{encryptedFile && <small>{encryptedFile.name} · {(encryptedFile.size / 1024).toFixed(1)} KB</small>}</label>
    <div className="crypto-actions"><button className="button-primary" onClick={() => void decryptFile()} disabled={decrypting || !encryptedFile}>{decrypting ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />} Dekripsi file</button></div>
    {decryptError && <p className="crypto-error">{decryptError}</p>}
    {decrypted && <div className="crypto-decrypted-card"><div><CheckCircle2 size={18} /><div><strong>Dekripsi berhasil</strong><small>File sudah kembali menjadi PNG yang dapat dibuka dan disimpan.</small></div></div><img src={decryptedPreview} alt={decrypted.filename} /><div className="crypto-decrypted-details"><span>Nama asli</span><strong>{decrypted.filename}</strong><span>Ukuran hasil</span><strong>{(decrypted.blob.size / 1024).toFixed(2)} KB</strong><span>MIME type</span><strong>{decrypted.blob.type || 'image/png'}</strong></div><button className="button-primary" onClick={() => downloadBlob(decrypted.blob, decrypted.filename)}><Download size={15} /> Simpan gambar hasil dekripsi</button></div>}
    <div className="crypto-local-notice"><ShieldCheck size={17} /><p>Uji gambar biasa dijalankan di browser. Untuk dekripsi AES, file .enc dikirim ke Edge Function melalui koneksi terautentikasi dan dibuka sementara di memori server. Hasil PNG diterima browser dan tidak dimasukkan otomatis ke galeri Drive.</p></div>
  </div>
}

export function EncryptedDriveLab({ notify, onAssetDeleted }: { notify: (message: string, tone?: 'success' | 'error' | 'info') => void; onAssetDeleted: (assetId: string) => Promise<void> }) {
  const pageSize = 24
  const [assets, setAssets] = useState<ProtectedImageAsset[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [openingId, setOpeningId] = useState('')
  const [preview, setPreview] = useState('')
  const [selected, setSelected] = useState<ProtectedImageAsset | null>(null)
  const [error, setError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<ProtectedImageAsset | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const refresh = async () => {
    setLoading(true); setError('')
    try {
      const firstPage = await listProtectedImages(pageSize, 0)
      setAssets(firstPage)
      setHasMore(firstPage.length === pageSize)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal memuat daftar Google Drive.')
    } finally { setLoading(false) }
  }

  const loadMore = async () => {
    if (loadingMore || loading || !hasMore) return
    setLoadingMore(true); setError('')
    try {
      const nextPage = await listProtectedImages(pageSize, assets.length)
      setAssets((current) => {
        const existingIds = new Set(current.map((asset) => asset.id))
        return [...current, ...nextPage.filter((asset) => !existingIds.has(asset.id))]
      })
      setHasMore(nextPage.length === pageSize)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal memuat aset Drive berikutnya.')
    } finally { setLoadingMore(false) }
  }

  useEffect(() => { void refresh() }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const openPreview = async (asset: ProtectedImageAsset) => {
    setOpeningId(asset.id); setError('')
    if (preview) URL.revokeObjectURL(preview)
    setPreview(''); setSelected(null)
    try { setPreview(await fetchProtectedImage(asset.id)); setSelected(asset) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Dekripsi foto gagal.') }
    finally { setOpeningId('') }
  }
  
  const confirmDeleteAsset = async () => {
    if (!deleteTarget || deleteBusy) return
    const asset = deleteTarget
    setDeleteBusy(true)
    setError('')
    try {
      await deleteProtectedImage(asset.id)
      setAssets((current) => current.filter((item) => item.id !== asset.id))
      if (selected?.id === asset.id) {
        if (preview) URL.revokeObjectURL(preview)
        setPreview('')
        setSelected(null)
      }
      await onAssetDeleted(asset.id)
      setDeleteTarget(null)
      notify('File terenkripsi dan metadata aset berhasil dihapus dari Drive dan Supabase.', 'success')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Gagal menghapus file terenkripsi.'
      setError(message)
      notify(message, 'error')
    } finally {
      setDeleteBusy(false)
    }
  }

  return <div className="crypto-module">
    <div className="crypto-module-heading"><div><span className="eyebrow-mini">GOOGLE DRIVE ASSET LIBRARY</span><h3>Galeri file terenkripsi</h3><p>Nama normal didekripsi dari metadata Supabase ketika galeri dimuat. Klik preview untuk mengambil dan mendekripsi gambar sementara.</p></div><span className="crypto-algo-pill">SERVER DECRYPT</span></div>
    <div className="crypto-info-grid"><div><strong>Penyimpanan</strong><p>Folder Drive berisi UUID.enc, bukan nama asli ataupun data PNG terbuka.</p></div><div><strong>Metadata</strong><p>Nama file normal tersimpan sebagai ciphertext AES-GCM di Supabase.</p></div><div><strong>Pratinjau</strong><p>Gambar didekripsi di backend saat diminta, lalu dikirim sebagai blob ke browser admin.</p></div></div>
    <div className="crypto-actions"><RefreshButton className="button-primary" size={15} loading={loading} onClick={refresh} label="Muat galeri Drive" /><span>{assets.length} gambar terdaftar di Ghardecia</span></div>
    {error && <p className="crypto-error">{error}</p>}
    {assets.length ? <div className="crypto-drive-gallery">{assets.map((asset) => <article className={selected?.id === asset.id ? 'crypto-drive-card selected' : 'crypto-drive-card'} key={asset.id}><div className="crypto-drive-card-preview">{selected?.id === asset.id && preview ? <img src={preview} alt={asset.filename} /> : <LockKeyhole size={23} />}</div><div><strong>{asset.filename}</strong><small>{(asset.byte_size / 1024).toFixed(1)} KB · {new Date(asset.created_at).toLocaleString('id-ID')}</small><code>{asset.id}.enc</code>{asset.delete_block_reason && <small className="crypto-drive-protected-note"><ShieldCheck size={12} /> {asset.delete_block_reason}</small>}</div><div className="crypto-drive-card-actions"><button className="button-outline compact" onClick={() => void openPreview(asset)} disabled={openingId === asset.id}>{openingId === asset.id ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />} Dekripsi & lihat</button><button type="button" className="crypto-drive-delete" onClick={() => setDeleteTarget(asset)} disabled={asset.is_deletable === false || deleteBusy} title={asset.delete_block_reason || 'Hapus file dari Drive'} aria-label={'Hapus ' + asset.filename}><Trash2 size={15} /></button></div></article>)}</div> : !loading && !error ? <div className="crypto-steg-placeholder secure-empty"><LockKeyhole size={26} /><strong>Belum ada file terenkripsi</strong><span>Gunakan langkah Proses Gambar dan simpan file .enc ke Drive.</span></div> : null}
    {assets.length > 0 && hasMore && <div className="crypto-actions"><button className="button-outline" onClick={() => void loadMore()} disabled={loadingMore || loading}>{loadingMore ? <LoaderCircle size={14} className="spin" /> : <ArrowRight size={14} />} {loadingMore ? 'Memuat aset...' : 'Muat 24 aset berikutnya'}</button></div>}
    {preview && selected && <div className="secure-decrypted-preview"><div><strong>Pratinjau hasil dekripsi</strong><span>{selected.filename} · {selected.mime_type}</span></div><img src={preview} alt={selected.filename} /><a className="button-outline crypto-download" href={preview} download={selected.filename}><Download size={15} /> Simpan gambar normal</a></div>}
    <div className="crypto-warning"><ShieldCheck size={17} /><p><strong>Catatan galeri:</strong> galeri hanya menampilkan aset yang dibuat melalui Crypto Lab dan tercatat di Supabase, bukan semua file manual dalam folder Drive. Aset yang masih digunakan Hero, Cerita Kami, atau produk tidak dapat dihapus sampai referensinya diganti.</p></div>
    <ConfirmDialog open={Boolean(deleteTarget)} title="Hapus file dari Drive?" description={deleteTarget ? 'File “' + deleteTarget.filename + '” dan metadata asetnya akan dihapus. Tindakan ini tidak dapat dibatalkan. File yang sedang dipakai website atau produk dilindungi.' : ''} confirmLabel="Ya, hapus file" busyLabel="Menghapus file..." busy={deleteBusy} variant="danger" icon={Trash2} onConfirm={confirmDeleteAsset} onCancel={() => { if (!deleteBusy) setDeleteTarget(null) }} />
  </div>
}

