# Wearly 本機換裝

適用於現有 Windows 版 Wearly，須已安裝 .venv-ai 及 CUDA 版 PyTorch。CatVTON 採 CC BY-NC-SA 4.0，限非商業用途。請僅使用本人或獲授權的成人著裝照和服裝圖。

## 安裝

1. 先依 README.md 安裝 install_ai.bat、install_cut.bat，關閉正在執行的本機服務。
2. 執行 install_gpu.bat。建立 .venv-vton 安裝 Diffusers，推論時沿用 .venv-ai 的 PyTorch。首次需連網從 PyPI 和 Hugging Face 下載套件與約 2.3 GB 權重，建議預留 6 GB。若中斷，可重跑。無須提供 Gemini 金鑰。
3. 安裝過程以合成色塊跑兩步 CUDA 推論。看到 CUDA smoke test passed 後執行 setup_mask.bat，再執行 start.bat。

## 使用

從搭配結果開啟「虛擬試穿」，可先做整套深度去背。按「本機 GPU 寫實換裝」，載入人物居中、正面站立且光線清楚的照片。挑上衣或下身，用綠色塗滿原衣物及新衣物會覆蓋的範圍，保留臉、手、頭髮。先用省顯存模式，按「本機生成一件」。完成後可比較、下載，或按「用結果接著換」重畫下件衣物範圍。關閉面板前請先下載需要的圖片。鞋子維持照片原樣。

本機路徑只把圖片送到 127.0.0.1 的 Wearly，在本機記憶體處理。生成程序結束會釋出模型顯存，下一次需重新載入。gpu_fit_status.json 只保留最近進度、時間、裝置、記憶體或錯誤類別，不存圖片。網站另有付費 Gemini 生成，需額外確認，GPU 失敗不會自動切換。此模式為視覺模擬，文字、花紋和比例可能有誤。

## 模型來源

- [CatVTON](https://huggingface.co/zhengchong/CatVTON) · Zheng Chong 等，使用 mix-48k-1024 注意力權重。本包自行實作局部遮罩及推論整合，未附模型檔。[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- [Stable Diffusion 1.5 Inpainting](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-inpainting) · U-Net 與排程設定
- [Stability AI VAE](https://huggingface.co/stabilityai/sd-vae-ft-mse) · 影像編解碼器
