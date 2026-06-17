import os
import glob
from pypdf import PdfReader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from sentence_transformers import SentenceTransformer
import faiss
import numpy as np
import pickle
from dotenv import load_dotenv

load_dotenv()

def ingest_docs():
    pdf_files = glob.glob("data/*.pdf")
    all_text = ""
    
    print(f"Found {len(pdf_files)} PDF files.")
    
    for pdf_file in pdf_files:
        print(f"Processing {pdf_file}...")
        reader = PdfReader(pdf_file)
        for page in reader.pages:
            all_text += page.extract_text() + "\n"
    
    # Chunk text
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=1000,
        chunk_overlap=100,
        length_function=len,
    )
    chunks = text_splitter.split_text(all_text)
    print(f"Created {len(chunks)} chunks.")
    
    # Generate embeddings
    print("Generating embeddings...")
    model = SentenceTransformer('all-MiniLM-L6-v2')
    embeddings = model.encode(chunks)
    
    # Build FAISS index
    dimension = embeddings.shape[1]
    index = faiss.IndexFlatL2(dimension)
    index.add(np.array(embeddings).astype('float32'))
    
    # Save index and chunks
    faiss.write_index(index, "faiss_index.bin")
    with open("chunks.pkl", "wb") as f:
        pickle.dump(chunks, f)
    
    print("Ingestion complete. Index and chunks saved.")

if __name__ == "__main__":
    ingest_docs()
