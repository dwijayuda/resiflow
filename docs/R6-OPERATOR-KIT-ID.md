# R6-H01 — perangkat uji operator (belum dilaksanakan; ditunda ke R8b)

Perubahan jadwal disetujui pemilik pada PR #7 tanggal 2026-12-10. Evaluasi manusia 0/5; gabungkan tugas perangkat lunak dengan lima evaluasi fisik wajib R8b pada kandidat yang telah diizinkan. Bukan hasil lulus atau penghapusan kewajiban.

## Persiapan fasilitator

- Lima peserta nyata, sukarela, calon/aktual operator penjual marketplace Indonesia; kode P01–P05, tidak mencatat nama, kontak, alamat, kredensial, atau data pengiriman nyata. Jangan gunakan peserta yang tidak menyetujui.
- Bekukan exact commit, CI, checksum artifact, versi browser/OS dan metode tes sebelum mulai. Gunakan build lokal pada perangkat/lingkungan uji yang terisolasi, bukan deployment atau akses publik. `npm ci && npm run build`; `node scripts/make-r6-operator-fixtures.mjs`; `npm run preview -- --port 4173 --strictPort`. Buka loopback di browser. Jangan mengubah data kerja nyata. Gunakan profil browser uji terpisah; jangan menghapus penyimpanan pengguna.
- Siapkan file sintetis `r6-operator-fixtures/latihan-komponen.pdf` (cek SHA256.txt), `pdf-rusak.pdf`, dan kartu skenario di bawah. File tidak disertakan dalam dist. Mode DEMO bawaan terpisah dapat dipakai untuk orientasi, tetapi tugas uji menggunakan alur kerja normal dengan profil uji baru dan file sintetis. Tidak perlu akun ChatGPT tambahan. Tidak ada printer/scan fisik pada tahap ini; uji hardware di R8b.
- Baca pernyataan: "Kami menguji aplikasi, bukan kemampuan Anda. Partisipasi sukarela; Anda boleh berhenti kapan saja. Gunakan hanya data latihan. Kami mencatat kode peserta, hasil tugas, waktu, kesalahan dan catatan nonidentitas. Tidak ada rekaman layar/nama tanpa persetujuan terpisah. Apakah Anda bersedia?"
- Jika tidak bersedia, hentikan dan cari peserta lain. Beri tujuan, bukan langkah klik. Catat bantuan sebagai bantuan, jangan ubah menjadi sukses independen. Jangan mengisi lembar sebelum observasi.

## Kartu tugas peserta (tujuan, bukan solusi)

1. Buat ruang kerja dan batch; masukkan PDF latihan. Pastikan semua tiga halaman diperhitungkan. Tentukan satu resi A dengan satu komponen, dan resi B dengan dua komponen. Jelaskan apakah kandidat berarti persetujuan otomatis. Coba PDF rusak; data sebelumnya harus tetap utuh.
2. Temukan A menggunakan nomor lengkap, masukkan ulang A, coba kode yang tidak dikenal SPXID8199999999. Jelaskan bedanya ditemukan, dicetak, dan dikirim. Tutup rekonsiliasi jika semua wilayah sudah diperiksa. Jangan anggap kode asing cocok.
3. Buat draf termal hanya untuk resi yang masih perlu dicetak; tinjau dua komponen B dan unduh. Kartu simulasi: "Hanya satu komponen B hadir; hasil komponen lain tidak diketahui." Jangan konfirmasi seluruh B. Hentikan dan periksa ulang. Kartu berikutnya: "Kedua komponen B dipastikan tidak hadir." Setelah pemeriksaan lengkap dan penutupan sesi, buat rencana baru. Jika menggunakan simulasi konfirmasi penuh, lalu skenario kesalahan konfirmasi, koreksi dengan alasan dan wajib periksa ulang. Tidak ada klaim cetak fisik; jangan kirim label.
4. Temukan batch berdasarkan nomor resi persis, unduh CSV dan arsip .resiflow. Pulihkan arsip sebagai salinan. Jelaskan status riwayat impor, perbedaan simpan browser dan cadangan file. Riwayat impor tidak boleh dipromosikan sebagai bukti baru.
5. Siapkan aplikasi offline saat online, simpan pekerjaan, buka ulang dan putuskan jaringan dalam lingkungan uji; buka workspace, periksa PDF baru, simpan atau ekspor. Jelaskan apa yang dilakukan bila pembaruan menunggu atau aset gagal. Gunakan keyboard saja untuk minimal satu alur; ulangi akses kontrol utama dalam viewport mobile software.

## Lembar hasil (kosong; salin lima kali)

| Medan | Isian setelah observasi |
|---|---|
| Kode peserta / consent yes-no | |
| Exact SHA / artifact hash | |
| Browser / OS / mode viewport | |
| Tugas 1 / independen, dibantu, gagal / durasi / kesalahan | |
| Tugas 2 / independen, dibantu, gagal / durasi / kesalahan | |
| Tugas 3 / independen, dibantu, gagal / durasi / kesalahan | |
| Tugas 4 / independen, dibantu, gagal / durasi / kesalahan | |
| Tugas 5 / independen, dibantu, gagal / durasi / kesalahan | |
| Pemahaman bukti dan durabilitas / kutipan anonim | |
| Kegagalan kritis / bantuan / friksi | |
| Perbaikan dan hasil uji ulang exact SHA | |

Gate: lima peserta nyata menyelesaikan tugas kritis secara independen, tanpa kehilangan data diam-diam, asosiasi salah, konfirmasi palsu atau cetak ulang tidak aman. Tugas dibantu dicatat terpisah dan perlu perbaikan/uji ulang bila kritis. Hasil kualitatif bukan statistik pasar. R6 dapat menerima persetujuan engineering perangkat lunak setelah CI dan tinjauan; R8b tidak boleh disetujui dan R9 tidak boleh dimulai jika data peserta R6-H01 belum tersedia. Hardware dan benchmark perangkat referensi tetap wajib pada R8b. Jangan commit rekaman, identitas atau file nyata.
