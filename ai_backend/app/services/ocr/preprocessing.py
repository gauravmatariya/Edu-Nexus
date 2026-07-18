import cv2
import numpy as np

class ImagePreprocessor:
    """
    OpenCV based image pre-processing pipeline to maximize OCR accuracy.
    """

    @staticmethod
    def process(image_array: np.ndarray) -> np.ndarray:
        """
        Execute the standard preprocessing pipeline.
        """
        img = image_array.copy()
        
        # 1. Grayscale Conversion
        if len(img.shape) == 3:
            img = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            
        # 2. Resize (scale up small images to improve Tesseract detection)
        # We target a height of at least 1000px if it's too small
        height, width = img.shape
        if height < 1000:
            scale = 1000.0 / height
            img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
            
        # 3. Noise Removal (Median Blur)
        img = cv2.medianBlur(img, 3)
        
        # 4. Contrast Enhancement
        # Using CLAHE (Contrast Limited Adaptive Histogram Equalization)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        img = clahe.apply(img)
        
        # 5. Thresholding (Binarization)
        # Adaptive thresholding works best for documents with varying illumination
        img = cv2.adaptiveThreshold(
            img, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 11, 2
        )
        
        # 6. Deskew (Basic orientation correction based on image moments or hough lines)
        # For a full enterprise implementation, deskewing involves finding text block angles.
        # We will implement a basic version that checks coordinate blocks, or just return as is 
        # since Tesseract --psm 3 handles moderate skew automatically.
        
        return img
