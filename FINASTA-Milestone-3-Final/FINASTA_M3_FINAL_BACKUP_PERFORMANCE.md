# Physical backup performance

Motorola Edge 70, Android 17, ARM64, local.finasta.f32a, schema 8. One run per size. Elapsed milliseconds below come from the on-device progress trace. External picker times are upper observations from ADB before tapping through first observed DocumentsUI focus. They include input dispatch and polling. No user choice time is counted in preparation.

| Transactions | Snapshot | Serialize | Scratch and other preparation | scrypt interval | Encrypt | Ready for picker | Picker seen by |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 274 | 7 | 1006 | 468 | 3 | 1758 | 2508 |
| 118 | 179 | 21 | 658 | 416 | 28 | 1302 | 1588 |
| 2018 | 268 | 109 | 1019 | 391 | 151 | 1938 | 2235 |
| 20018 | 567 | 970 | 5337 | 490 | 1613 | 8977 | 9348 |

| Transactions | Picker interval excluded | Create and write | Readback | App total excluding picker | Wall elapsed | Bytes | Sample PSS / RSS KiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 0 | 46482 | 402 | 119 | 2280 | 48762 | 12504 | Not sampled |
| 118 | 8484 | 163 | 66 | 1531 | 10015 | 114118 | 229881 / 321068 |
| 2018 | 8574 | 205 | 91 | 2234 | 10808 | 612364 | 286418 / 381900 |
| 20018 | 8390 | 241 | 160 | 9378 | 17768 | 5479414 | 309402 / 405200 |

Empty row has one additional millisecond between selection and writing. Stage sums are rounded. The Android provider creates the encrypted document directly. No export temporary file exists. Memory samples follow export and do not measure peak usage. See screens/empty-timing.png and screens/timing*.png.

The older test APK took over two minutes before showing the picker. The delay did not recur in this run. Prior code had no stage timings, so the historical contribution of each optimization cannot be isolated. The current large-file cost is dominated by scratch preparation and verification. No cryptographic parameters were weakened. The timings measure the configured derive call, not an independent native method trace.
