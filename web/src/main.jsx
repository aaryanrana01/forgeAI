import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./index.css";
import "./theme";
import Layout from "./components/Layout";
import Overview from "./pages/Overview";
import Runs from "./pages/Runs";
import RunDetail from "./pages/RunDetail";
import Build from "./pages/Build";
import Chat from "./pages/Chat";
import { Empty } from "./components/ui";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Overview />} />
          <Route path="runs" element={<Runs />} />
          <Route path="runs/:name" element={<RunDetail />} />
          <Route path="build" element={<Build />} />
          <Route path="chat" element={<Chat />} />
          <Route path="*" element={<Empty title="This page does not exist">Use the menu to go back to the overview.</Empty>} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
